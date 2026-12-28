// Spotify stream totals by recording (ISRC), for the play counts mod. Asks what
// Spotify's web player asks, signed out: with the visitor token that Spotify
// puts in its public embed pages. Two small answers per album, no page to run.
const TIMEOUT = 8000
const KEEP = 600000
const FIRST_PAUSE = 60000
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

function createStreams(request = fetch, { timeout = TIMEOUT, firstPause = FIRST_PAUSE } = {}) {
  let failures = 0
  let pause = firstPause
  let pausedUntil = 0
  let queue = Promise.resolve()

  async function send(url, options = {}) {
    const response = await request(url, {
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
      ...options,
    })
    if (response.ok) return response
    const wait = Number(response.headers.get('retry-after')) || 0
    if (response.status === 429) pausedUntil = Date.now() + Math.max(60, wait) * 1000
    throw Object.assign(Error('Spotify answered ' + response.status), { status: response.status })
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
    return answer.data.albumUnion.tracksV2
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
  const listed = (songs) => songs.map(({ title, duration, count }) => [title, duration, count])

  async function find(isrc, duration, album) {
    const found = (await search('track', 'isrc:' + isrc)).filter(
      (track) => ID.test(track.album?.id) && near(track.duration_ms / 1000, duration),
    )
    const match = found.find((track) => same(track.album.name, album)) || found[0]
    if (!match) return { count: null, rows: [] }

    const songs = await readAlbum(match.album.id)
    const titled = songs.filter((song) => same(song.title, match.name) && near(song.duration, match.duration_ms / 1000))
    // Two that fit equally are not a match.
    const song = songs.find(({ id }) => id === match.id) || (titled.length === 1 ? titled[0] : null)
    return { count: song?.count ?? null, rows: listed(songs) }
  }

  /** An album by its barcode. Spotify lists some with a zero in front. */
  async function findAlbum(upc) {
    for (const code of [upc, ...(upc.length === 12 ? ['0' + upc] : [])]) {
      const found = (await search('album', 'upc:' + code)).filter(({ id }) => ID.test(id))
      if (found.length === 1) return { count: null, rows: listed(await readAlbum(found[0].id)) }
    }
    return { count: null, rows: [] }
  }

  /** Both give { count, rows } with the album's songs, or null when unavailable. */
  async function visit(run) {
    if (Date.now() < pausedUntil) return null
    try {
      const result = await run()
      failures = 0
      pause = firstPause
      return result
    } catch {
      if (++failures >= 2) {
        failures = 0
        pausedUntil = Math.max(pausedUntil, Date.now() + pause)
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
