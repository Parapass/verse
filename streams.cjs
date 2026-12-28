// Spotify stream totals by recording (ISRC), for the play counts mod. Asks what
// Spotify's web player asks, signed out: with the visitor token that Spotify
// puts in its public embed pages. Two small answers per album, no page to run.
//
// Spotify allows few searches. So what they found is kept in a file, and so is
// the time until which Spotify wants to be left alone.
const fs = require('node:fs')
const path = require('node:path')
const TIMEOUT = 8000
const KEEP = 600000
const FIRST_PAUSE = 60000
const DAY = 86400000
// A song Spotify doesn't have may still come out there.
const KEEP_MISS = 3 * DAY
const LONGEST_WAIT = 7 * DAY
const MOST_FOUND = 5000
const ISRC = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/
const ID = /^[a-zA-Z0-9]{22}$/

const PLAYER = 'https://open.spotify.com/album/0hm7PiBu72tRliLqLfiKy1'
const EMBED = PLAYER.replace('.com/', '.com/embed/')
const SEARCH = 'https://api.spotify.com/v1/search?'
const QUERIES = 'https://api-partner.spotify.com/pathfinder/v2/query'
// Spotify knows its queries by hash. After it drops this one, the current one
// is read from the player's script.
const ALBUM_QUERY = '0b6ce3511e1b02e4a40fa95440f992acbe85080eb308af9194322d708fc1914f'
// Songs of an album in one answer, and answers at most.
const PART = 300
const MOST_PARTS = 5

const near = (a, b) => !a || !b || Math.abs(a - b) <= 3
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** What searches found, by ISRC and length or by barcode: { at, album } and for
 *  songs { id, name, seconds }, or only { at } for a miss. Also `waits`, until
 *  when not to ask Spotify for a `search` or for `other` things. */
function createMemory(file, saveDelay) {
  let found = new Map()
  const waits = { search: 0, other: 0 }
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    found = new Map(saved.found.filter(([, entry]) => entry.at && (!entry.album || ID.test(entry.album))))
    // A wrong clock must not stop it for good.
    for (const kind in waits) waits[kind] = Math.min(saved.waits[kind] || 0, Date.now() + LONGEST_WAIT)
  } catch {
    // None yet, or damaged: start over.
  }

  let timer
  function save() {
    clearTimeout(timer)
    timer = undefined
    if (!file) return
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file + '.tmp', JSON.stringify({ waits, found: [...found] }), { mode: 0o600 })
      fs.renameSync(file + '.tmp', file)
    } catch {
      // Then only until Deezer quits.
    }
  }
  return {
    waits,
    wait(kind, ms) {
      waits[kind] = Date.now() + Math.min(LONGEST_WAIT, ms)
      save()
    },
    get(key) {
      const entry = found.get(key)
      return entry && (entry.album || Date.now() - entry.at < KEEP_MISS) ? entry : undefined
    },
    set(key, entry) {
      found.delete(key)
      if (entry) found.set(key, entry)
      if (found.size > MOST_FOUND) found.delete(found.keys().next().value)
      timer ??= setTimeout(save, saveDelay).unref()
      return entry
    },
  }
}

function createStreams(request = fetch, { timeout = TIMEOUT, firstPause = FIRST_PAUSE, file, saveDelay = 1000 } = {}) {
  const memory = createMemory(file, saveDelay)
  let failures = 0
  let pause = firstPause
  let pausedUntil = 0
  let queue = Promise.resolve()

  async function send(url, options = {}) {
    const kind = url.startsWith(SEARCH) ? 'search' : 'other'
    if (Date.now() < memory.waits[kind]) throw Object.assign(Error('Spotify wants a pause.'), { waiting: true })
    const response = await request(url, {
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
      ...options,
    })
    if (response.ok) return response
    const waiting = response.status === 429
    if (waiting) memory.wait(kind, Math.max(60, Number(response.headers.get('retry-after')) || 0) * 1000)
    throw Object.assign(Error('Spotify answered ' + response.status), { status: response.status, waiting })
  }

  let visitor = { token: '', until: 0 }
  async function visitorToken() {
    if (Date.now() < visitor.until) return visitor.token
    const html = await (await send(EMBED)).text()
    const [, data] = /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s.exec(html) || []
    const found = JSON.parse(data).props.pageProps.state.settings.session
    if (!found.isAnonymous || !found.accessToken) throw Error('No visitor token.')
    visitor = { token: found.accessToken, until: found.accessTokenExpirationTimestampMs - 60000 }
    return visitor.token
  }
  async function ask(url, options = {}) {
    const headers = { ...options.headers, Authorization: 'Bearer ' + (await visitorToken()) }
    try {
      return await (await send(url, { ...options, headers })).json()
    } catch (error) {
      if (error.status === 401) visitor.until = 0
      throw error
    }
  }

  const search = async (type, q) => {
    const answer = await ask(SEARCH + new URLSearchParams({ type, limit: '10', q }))
    return answer[type + 's'].items.filter(Boolean)
  }

  let hash = ALBUM_QUERY
  async function currentHash() {
    const html = await (await send(PLAYER)).text()
    const [script] = /https:\/\/open\.spotifycdn\.com\/cdn\/build\/web-player\/web-player\.\w+\.js/.exec(html) || []
    if (!script) throw Error('No player script.')
    const [, found] = /"getAlbum","query","([0-9a-f]{64})"/.exec(await (await send(script)).text()) || []
    if (!found || found === hash) throw Error('No album query.')
    return found
  }
  async function askAlbum(id, offset) {
    const body = () =>
      JSON.stringify({
        operationName: 'getAlbum',
        variables: { uri: 'spotify:album:' + id, locale: '', offset, limit: PART },
        extensions: { persistedQuery: { version: 1, sha256Hash: hash } },
      })
    const headers = { 'Content-Type': 'application/json' }
    const post = () => ask(QUERIES, { method: 'POST', headers, body: body() })
    const answer = await post().catch(async (error) => {
      if (error.status !== 412) throw error // "Invalid query hash"
      hash = await currentHash()
      return post()
    })
    const songs = answer.data?.albumUnion?.tracksV2
    if (!songs) throw Object.assign(Error('No such album.'), { gone: true })
    return songs
  }

  /** Albums read before, by ID, as their songs are asked for one by one. */
  const albums = new Map()
  /** The songs of an album. One without a total has null: Spotify gives 0 for
   *  songs with few plays. */
  async function readAlbum(id) {
    const known = albums.get(id)
    if (known?.until > Date.now()) return known.songs
    const songs = []
    for (let part = 0; part < MOST_PARTS; part++) {
      const { items, totalCount } = await askAlbum(id, part * PART)
      for (const { track } of items) {
        const count = Number(track.playcount)
        songs.push({
          id: track.uri.split(':').pop(),
          title: track.name,
          duration: Math.round(track.duration.totalMilliseconds / 1000),
          count: Number.isSafeInteger(count) && count > 0 ? count : null,
        })
      }
      if (!items.length || songs.length >= totalCount) break
    }
    albums.delete(id)
    albums.set(id, { songs, until: Date.now() + KEEP })
    if (albums.size > 30) albums.delete(albums.keys().next().value)
    return songs
  }
  /** Reads the album of something remembered, and forgets it if the album is
   *  gone, unless it was only just found. */
  async function readFound(key, entry) {
    try {
      return await readAlbum(entry.album)
    } catch (error) {
      if (error.gone && Date.now() - entry.at > DAY) memory.set(key)
      throw error
    }
  }
  const listed = (songs) => songs.map(({ title, duration, count }) => [title, duration, count])

  async function searchSong(isrc, duration, album) {
    const found = (await search('track', 'isrc:' + isrc)).filter(
      (track) => ID.test(track.album?.id) && near(track.duration_ms / 1000, duration),
    )
    const match = found.find((track) => same(track.album.name, album)) || found[0]
    if (!match) return { at: Date.now() }
    const { id, name, duration_ms: ms } = match
    return { at: Date.now(), album: match.album.id, id, name, seconds: ms / 1000 }
  }
  async function find(isrc, duration, album) {
    const key = isrc + ' ' + duration
    const match = memory.get(key) || memory.set(key, await searchSong(isrc, duration, album))
    if (!match.album) return { count: null, rows: [] }

    const songs = await readFound(key, match)
    const titled = songs.filter((song) => same(song.title, match.name) && near(song.duration, match.seconds))
    // Two that fit equally are not a match.
    const song = songs.find(({ id }) => id === match.id) || (titled.length === 1 ? titled[0] : null)
    return { count: song?.count ?? null, rows: listed(songs) }
  }

  /** An album by its barcode. Spotify lists some with a zero in front. */
  async function searchAlbum(upc) {
    for (const code of [upc, ...(upc.length === 12 ? ['0' + upc] : [])]) {
      const found = (await search('album', 'upc:' + code)).filter(({ id }) => ID.test(id))
      if (found.length === 1) return { at: Date.now(), album: found[0].id }
    }
    return { at: Date.now() }
  }
  async function findAlbum(upc) {
    const match = memory.get(upc) || memory.set(upc, await searchAlbum(upc))
    return { count: null, rows: match.album ? listed(await readFound(upc, match)) : [] }
  }

  /** Both give { count, rows } with the album's songs, or null when unavailable. */
  async function visit(run) {
    if (Date.now() < pausedUntil) return null
    try {
      const result = await run()
      failures = 0
      pause = firstPause
      return result
    } catch (error) {
      if (!error.waiting && ++failures >= 2) {
        failures = 0
        pausedUntil = Date.now() + pause
        pause = Math.min(KEEP, pause * 2)
      }
      return null
    }
  }
  // One at a time, so that songs of one album read it once.
  const next = (run) => (queue = queue.then(() => visit(run)))
  return {
    lookup: async (isrc, duration = 0, album = '') =>
      ISRC.test(isrc) ? next(() => find(isrc, duration, album)) : null,
    album: async (upc) => (/^\d{12,14}$/.test(upc) ? next(() => findAlbum(upc)) : null),
  }
}

module.exports = { createStreams }
