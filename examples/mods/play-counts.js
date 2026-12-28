// @name Play counts
// @description Shows Spotify stream totals from public charts and album pages. No Spotify app or sign-in.

// Optional overrides by Deezer track ID. These always take priority.
const PLAYS = {
  // 3135556: 1234567,
}

const DAY = 86400000
const normalize = (name) => name.normalize('NFKC').replace(/[’‘]/g, "'").trim().replace(/\s+/g, ' ').toLowerCase()
const charts = new Map()
let stopped = false

// Chart lookups use the public artist index and artist IDs.
// Kworb receives the artist page request, never the Deezer track ID or title.
async function chart(id) {
  const cached = charts.get(id)
  if (cached && cached.until > Date.now()) return cached.value
  if (!window.versePlayChart) throw Error('Update the Verse CLI and keep the filename play-counts.js.')
  const value = window.versePlayChart(id).then((rows) => {
    if (id.startsWith('popular:')) {
      if (!rows) throw Error('Public artist lookup unavailable.')
    } else if (!rows?.length) throw Error('Could not load the Kworb chart.')
    const entries = new Map()
    for (const [name, value] of rows) {
      const key = normalize(name)
      // Avoid guessing when different recordings share a title.
      entries.set(key, entries.has(key) && entries.get(key) !== value ? null : value)
    }
    return entries
  })
  if (charts.size >= 100) {
    const oldest = [...charts.keys()].find((key) => key !== 'artists')
    charts.delete(oldest)
  }
  charts.set(id, { until: Date.now() + DAY, value })
  try {
    return await value
  } catch (error) {
    // Back off if a chart fails instead of retrying once per song.
    charts.set(id, { until: Date.now() + 60000, value })
    throw error
  }
}

// Kworb lists many more artists by monthly listeners than by total streams.
// Follow its pagination only after a miss. Share the work across simultaneous
// lookups and retain just the name/ID pairs, never the page HTML.
let directory
async function loadDirectory() {
  const entries = new Map()
  for (let n = 1; n <= 20 && !stopped; n++) {
    const key = 'listeners:' + n
    let page = verse.storage.get(key)
    if (!page || Date.now() - page.at >= 7 * DAY) {
      const fresh = await window.versePlayChart(key)
      if (stopped) break
      if (fresh?.rows?.length) {
        page = { ...fresh, at: Date.now() }
        try {
          verse.storage.set(key, page)
        } catch {
          /* Storage full. Use this session's copy. */
        }
      }
    }
    if (!page?.rows?.length) break
    for (const [name, id] of page.rows) {
      const key = normalize(name)
      entries.set(key, entries.has(key) && entries.get(key) !== id ? null : id)
    }
    if (!page.more) break
  }
  return entries
}

// Keep a bounded set of last-known counts across launches. Refresh stale ones
// when visible, retaining the old value if the chart is temporarily offline.
const saved = new Map(verse.storage.get('totals', []))
let saveTimer
function save() {
  clearTimeout(saveTimer)
  saveTimer = undefined
  verse.storage.set('totals', [...saved])
}
verse.onStop(() => {
  stopped = true
  clearTimeout(retryTimer)
  charts.clear()
  if (saveTimer) save()
})

// Spotify's album page, found by recording ID. One page has every song of the
// album, so songs of the same Deezer album wait for it and look there first.
const ISRC = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/
const recording = (song) => (song.isrc || '').toUpperCase().replace(/[- ]/g, '')
const albums = new Map()
const albumOf = (song) => (song.album ? normalize(song.artist || '') + '\n' + normalize(song.album) : recording(song))
// Spotify often names guests in the title where Deezer does not.
const bare = (title) => normalize(title.replace(/\s*[([](?:feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/gi, ''))
function inAlbum(rows, song) {
  const near = rows.filter(([, duration]) => song.duration && Math.abs(duration - song.duration) <= 3)
  for (const name of [normalize, bare]) {
    const same = near.filter(([title]) => name(title) === name(song.title || ''))
    if (same.length) return same.length === 1 ? same[0][2] : undefined
  }
}
function ask(song) {
  const seconds = Math.min(99999, Math.round(song.duration || 0))
  const album = (song.album || '').replace(/\s+/g, ' ').slice(0, 300)
  return window.versePlayChart('spotify:' + recording(song) + ':' + seconds + ':' + album)
}
// Songs that Spotify gave no answer for, such as while offline: asked again later.
const RETRY = 75000
const waiting = new Map()
const tries = new Map()
let retryTimer
function retryLater(id, publish) {
  const count = (tries.get(id) || 0) + 1
  if (stopped || !publish || count > 5) return
  tries.set(id, count)
  waiting.set(id, publish)
  retryTimer ??= setTimeout(() => {
    retryTimer = undefined
    const again = new Map(waiting)
    waiting.clear()
    const ids = [...again.keys()]
    plays(ids, (id, value) => again.get(id)?.(id, value)).catch(() => {})
  }, RETRY)
}
const unanswered = new WeakSet()

// What Spotify's search does not have, and albums searched for already.
const unlisted = new Set()
const searched = new Set()
const searchedSongs = new Set()
/** Spotify allows few searches, so one for the album comes first, and songs are
 *  only searched for if it isn't found or the song isn't on it.
 *  `others()` gives the songs listed with it. */
async function onSpotify(song, others) {
  const isrc = recording(song)
  if (!ISRC.test(isrc)) return
  const key = albumOf(song)
  const before = albums.get(key)
  const run = async () => {
    let rows = (await before) || []
    let count = inAlbum(rows, song)
    if (count !== undefined || stopped) return { rows, count }
    let silent = false
    const look = async (code, query) => {
      if (unlisted.has(code)) return { count: null, rows: [] }
      const found = await query()
      if (!found) silent = true
      else if (found.rows.length > rows.length) rows = found.rows
      else if (!found.rows.length && found.count == null) unlisted.add(code)
      return found
    }
    const done = (count) => {
      if (silent && count == null) unanswered.add(song)
      else unanswered.delete(song)
      return { rows, count }
    }

    // The album, by its barcode.
    if (song.albumId && !searched.has(key)) {
      const upc = (await verse.album(song.albumId).catch(() => null))?.upc
      if (stopped) return { rows }
      const known = /^\d{12,14}$/.test(upc)
      if (!known || (await look(upc, () => window.versePlayChart('spotify:upc:' + upc)))) searched.add(key)
      count = inAlbum(rows, song)
      if (count !== undefined || stopped) return done(count)
    }

    // The song, by its recording ID.
    const found = await look(isrc, () => ask(song))
    if (!found || found.count != null || rows.length || !song.album || searchedSongs.has(key)) return done(found?.count)

    // Spotify's search misses some recordings. Look for the album's others, once.
    const siblings = (await others()).filter((other) => albumOf(other) === key && ISRC.test(recording(other)))
    for (const other of siblings.slice(0, 15)) {
      if (stopped || rows.length) break
      if (!(await look(recording(other), () => ask(other)))) return done()
    }
    searchedSongs.add(key)
    return done(inAlbum(rows, song))
  }
  const result = run()
  albums.delete(key)
  albums.set(
    key,
    result.then(
      ({ rows }) => rows,
      () => [],
    ),
  )
  if (albums.size > 50) albums.delete(albums.keys().next().value)
  return (await result).count
}

// Share three lookup slots even if scrolling requests several batches at once.
const workers = [Promise.resolve(), Promise.resolve(), Promise.resolve()]
let next = 0
function schedule(run) {
  const slot = next++ % workers.length
  workers[slot] = workers[slot].then(run, run)
  return workers[slot]
}

async function plays(ids, publish) {
  const found = {}
  const missing = []
  for (const id of ids) {
    if (Object.hasOwn(PLAYS, id)) {
      found[id] = PLAYS[id]
      continue
    }
    const entry = saved.get(id)
    if (entry) found[id] = entry.count
    if (!entry || Date.now() - entry.at >= DAY) missing.push(id)
  }
  if (!missing.length) return found
  for (const [id, count] of Object.entries(found)) publish?.(id, count)
  for (const id of missing) if (!Object.hasOwn(found, id)) publish?.(id, 'Loading…')
  let failure
  let artists
  try {
    artists = await chart('artists')
  } catch (error) {
    failure = error
  }
  const songs = new Map()
  const songOf = (id) => {
    if (!songs.has(id)) songs.set(id, verse.song(id))
    return songs.get(id)
  }
  const others = async () => {
    const all = await Promise.allSettled(ids.map(songOf))
    return all.filter(({ value }) => value).map(({ value }) => value)
  }
  async function lookup(id) {
    if (stopped) return
    try {
      const song = await songOf(id)
      if (stopped) return
      const name = song.artist && normalize(song.artist)
      let artist = name && artists?.get(name)
      let count
      const charted = async () => {
        if (!artist || !song.title) return
        try {
          count = (await chart(artist)).get(normalize(song.title))
        } catch (error) {
          failure = error
        }
      }
      await charted()
      if (!stopped && count == null) count = await onSpotify(song, others)
      // Without a Spotify page, try the longer list of artists.
      if (!stopped && count == null && name && song.title && artist === undefined && artists) {
        directory ??= loadDirectory()
        artist = (await directory).get(name)
        if (stopped) return
        await charted()
      }
      // An artist doesn't need to be on any chart for this lookup.
      if (!stopped && count == null && !artist && name && song.title) {
        try {
          count = (await chart('popular:' + name)).get(normalize(song.title))
        } catch (error) {
          failure = error
        }
      }
      // Spend quota only on songs missing from the free charts.
      if (!stopped && count == null && window.verseIsrcCounts) {
        const isrc = recording(song)
        if (!ISRC.test(isrc)) return
        count = await window.versePlayChart('isrc:' + isrc)
        if (count?.status)
          throw Error('ISRC lookup unavailable (' + count.status + '). Check your RapidAPI key and quota.')
        if (count === 0) count = '<1,000'
      }
      if (stopped || (count !== '<1,000' && (!Number.isSafeInteger(count) || count < 0))) return
      found[id] = count
      publish?.(id, count)
      saved.delete(id)
      saved.set(id, { at: Date.now(), count })
      if (saved.size > 2000) saved.delete(saved.keys().next().value)
      saveTimer ??= setTimeout(save, 500)
    } catch (error) {
      failure = error
    } finally {
      // Nothing found: take the loading text away.
      if (!Object.hasOwn(found, id)) {
        publish?.(id, '')
        const song = await songOf(id).catch(() => null)
        if (song && unanswered.has(song)) retryLater(id, publish)
      }
    }
  }
  await Promise.all(missing.map((id) => schedule(() => lookup(id))))
  if (failure && !stopped && !Object.keys(found).length) throw failure
  return found
}

verse.addTrackNumbers(plays, 'Plays')
