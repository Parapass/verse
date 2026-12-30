import { allSources, sourceKind } from './sources.js'

// Synced lyrics kept on this device, so that a song heard again asks nobody.
// After two weeks the saved lyrics still show at once, while Verse looks for
// a new or better sync in the background. Lives in IndexedDB, apart from the
// settings. Entries: { id, at, got, used, isrc, data, order, red }, where `at` is the last
// check, `got` when the lyrics were last received, `data` the lyrics as looked up, `order`
// the sources wanted then and `red` the translations found, once
// there is an answer: { rows, writers }, or null when there are none. `redFrom`
// tells who was asked for them (TRANSLATORS).
export const LYRICS_AGE = 14 * 86400000
export const LYRICS_SONGS = 500
/** Spicy Lyrics' terms: what it returned is received again or deleted within 30
 *  days. That is how a sync its maker has withdrawn disappears. */
export const SPICY_LIMIT = 30 * 86400000
/** Entries from before `got` was kept only know their last check. */
const expired = ({ got, at, data }, now = Date.now()) =>
  data?.source !== 'deezer' && !(now - (got ?? at) < SPICY_LIMIT && now >= (got ?? at) - 86400000)

/** A copy as JSON: rows get DOM nodes once they are drawn. */
const plainLyrics = (value) => JSON.parse(JSON.stringify(value))

/** Who is asked for translations. Raise it with a new one, and songs without a
 *  translation are asked for again. 1, or nothing: lrc.red. 2: Deezer too. */
const TRANSLATORS = 2

/** The parts of the found rows that adding translations reads. */
export function slimLrcRed(red) {
  if (!red) return red
  // Lines without one stay, or they would get their neighbour's.
  const rows = red.some((row) => row.translation) ? red : []
  return {
    rows: rows.map(({ at, text, bg, translation }) => ({ at, text, bg: bg && { text: bg.text }, translation })),
    writers: red.writers || [],
    ...(red.deezer && { deezer: true }),
    ...(red.foreign && { foreign: true }),
  }
}
/** An entry's translations as the rows they came from, null when there are
 *  none, or undefined to ask again: Deezer was not asked but is wanted
 *  (`useDeezer`), or the other way round. */
export function cachedLrcRed({ red, redFrom }, useDeezer = true) {
  const wanting = !red?.rows.length || red.foreign
  if (useDeezer ? wanting && redFrom !== TRANSLATORS : red?.deezer) return undefined
  return red && Object.assign([...red.rows], { ...red, rows: undefined })
}

/** Is it time to look for a better sync? Lyrics found without a Spicy Lyrics
 *  key are looked up again as soon as there is one, and so are Deezer's from
 *  before their Spotify ID was kept. So are lyrics found when the user wanted
 *  the sources in another order (`order`), unless the first is what they are from. */
export function lyricsDue(entry, hasKey, now = Date.now(), order = null) {
  const found = entry.order ?? allSources({}).join()
  if (order && found !== order.join() && sourceKind(entry.data) !== order[0]) return true
  const { unkeyed, source, spotify } = entry.data
  const incomplete = unkeyed || (source === 'deezer' && spotify === undefined)
  return !(now - entry.at < LYRICS_AGE && now >= entry.at - 86400000) || !!(incomplete && hasKey)
}

/** What to do with `data`, just looked up, given the `saved` lyrics:
 *  'replace' them, 'keep' them as checked, or 'ignore' a failed lookup. */
export function lyricsVerdict(saved, data, order = allSources({})) {
  if (data.partial) return saved ? 'ignore' : ''
  if (!data.rows?.length) return data.missing ? 'keep' : 'ignore'
  // Deezer only stands in for what goes before it.
  const rank = (lyrics) => order.indexOf(sourceKind(lyrics))
  if (saved && data.source === 'deezer' && saved.source !== 'deezer' && rank(saved) < rank(data))
    return data.unkeyed ? 'ignore' : 'keep'
  return 'replace'
}

/** Without IndexedDB the lyrics are kept until the page closes. `useDeezer`
 *  tells whether Deezer is asked for translations now. */
export function createLyricsCache(idb = globalThis.indexedDB, name = 'verse-lyrics', useDeezer = () => true) {
  const kept = (red) => ({ red: slimLrcRed(red), redFrom: useDeezer() ? TRANSLATORS : 1 })
  const memory = new Map()
  let opening = null
  const done = (request) =>
    new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  /** Deletes what is too old, also of songs that are never played again. */
  function sweep(db) {
    const request = db.transaction('songs', 'readwrite').objectStore('songs').openCursor()
    return new Promise((resolve, reject) => {
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return resolve()
        if (expired(cursor.value)) cursor.delete()
        cursor.continue()
      }
    })
  }
  function open() {
    opening ??= (async () => {
      if (!idb) return null
      const request = idb.open(name, 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('songs', { keyPath: 'id' }).createIndex('used', 'used')
      }
      const db = await done(request)
      await sweep(db).catch(() => {})
      db.onclose = () => (opening = null)
      db.onversionchange = () => {
        opening = null
        db.close()
      }
      return db
    })().catch(() => null)
    return opening
  }
  const store = async (mode) => (await open())?.transaction('songs', mode).objectStore('songs')

  // One at a time, so that later changes build on earlier ones. A storage
  // that fails or hangs only means asking the servers again.
  let last = Promise.resolve()
  function queue(work) {
    const result = last.then(work).catch(() => null)
    let timer
    const timeout = new Promise((resolve) => {
      timer = setTimeout(resolve, 1500, null)
    })
    last = Promise.race([result, timeout]).finally(() => clearTimeout(timer))
    return last
  }
  const read = async (id) => {
    const songs = await store('readonly')
    const entry = songs ? await done(songs.get(id)) : plainLyrics(memory.get(id) || null)
    return entry?.data?.rows?.length && !expired(entry) ? entry : null
  }
  async function write(entry, checkLimit = true) {
    const songs = await store('readwrite')
    if (!songs) {
      memory.delete(entry.id)
      memory.set(entry.id, plainLyrics(entry))
      for (const id of memory.keys()) {
        if (memory.size <= LYRICS_SONGS) break
        memory.delete(id)
      }
      return
    }
    await done(songs.put(entry))
    if (!checkLimit) return
    // Make room by dropping the songs not heard for longest.
    let extra = (await done(songs.count())) - LYRICS_SONGS
    if (extra <= 0) return
    const oldest = songs.index('used').openCursor()
    oldest.onsuccess = () => {
      const cursor = oldest.result
      if (!cursor || extra-- <= 0) return
      cursor.delete()
      cursor.continue()
    }
  }

  return {
    /** How many songs have lyrics here, or null when that can't be told. */
    count: () =>
      queue(async () => {
        const songs = await store('readonly')
        return songs ? done(songs.count()) : memory.size
      }),
    /** Delete the lyrics of all songs. Resolves to whether that worked. */
    clear: () =>
      queue(async () => {
        const songs = await store('readwrite')
        if (songs) await done(songs.clear())
        memory.clear()
        return true
      }),
    /** The entry for a song, or null. */
    get: (id) =>
      queue(async () => {
        const entry = id ? await read(id) : null
        if (entry) await write({ ...entry, used: Date.now() }, false).catch(() => {})
        return entry
      }),
    /** Keep `data` as the lookup returned it, before it is drawn. Leaving
     *  out `red` keeps the answer there is. `order` is that of the sources. */
    put(id, isrc, data, red, order) {
      if (!id || !data.rows?.length || data.partial) return Promise.resolve(null)
      const now = Date.now()
      const entry = plainLyrics({
        id,
        at: now,
        got: now,
        used: now,
        isrc,
        data,
        order: order?.join(),
        ...(red !== undefined && kept(red)),
      })
      return queue(async () => {
        const saved = red === undefined ? await read(id) : null
        if (saved && saved.isrc === isrc && saved.red !== undefined) {
          entry.red = saved.red
          entry.redFrom = saved.redFrom
        }
        await write(entry)
      })
    },
    /** Add what became known later: isrc, red, or at when checked again. That
     *  doesn't make the lyrics themselves any newer. */
    update(id, changes) {
      const { red, ...rest } = changes
      const added = plainLyrics({ ...rest, ...(red !== undefined && kept(red)) })
      return queue(async () => {
        const entry = id ? await read(id) : null
        if (entry) await write({ got: entry.at, ...entry, ...added }, false)
      })
    },
  }
}
