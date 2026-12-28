import test from 'node:test'
import assert from 'node:assert/strict'
import streams from '../streams.cjs'

const id = (letter) => letter.repeat(22)
const hit = (album, name, seconds = 180) => ({
  id: id('s'),
  name: 'Song',
  duration_ms: seconds * 1000,
  album: { id: album, name },
})
const track = (name, playcount, seconds = 180, own = id('o')) => ({
  track: { uri: 'spotify:track:' + own, name, playcount, duration: { totalMilliseconds: seconds * 1000 } },
})
const EMBED =
  '<script id="__NEXT_DATA__" type="application/json">' +
  JSON.stringify({
    props: {
      pageProps: {
        state: {
          settings: {
            session: {
              accessToken: 'guest',
              accessTokenExpirationTimestampMs: Date.now() + 3600000,
              isAnonymous: true,
            },
          },
        },
      },
    },
  }) +
  '</script>'
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers })

/** Spotify, with the `found` songs and albums and the songs of every album. */
function spotify({ songs = [], albums = {}, tracks = [], hash, limited } = {}) {
  const log = []
  const request = async (url, options) => {
    assert.equal(options.credentials, 'omit')
    if (url.includes('/embed/')) return log.push('token') && new Response(EMBED)
    if (url.startsWith('https://open.spotify.com/album/'))
      return new Response('<script src="https://open.spotifycdn.com/cdn/build/web-player/web-player.0a1b.js">')
    if (url.includes('spotifycdn')) return new Response(`x("getAlbum","query","${hash}",null)`)
    assert.equal(options.headers.Authorization, 'Bearer guest')
    if (limited) return log.push('limited') && json({}, 429, { 'retry-after': '3600' })
    if (url.includes('/search?')) {
      const query = new URL(url).searchParams
      log.push(query.get('q'))
      return json({ tracks: { items: songs }, albums: { items: albums[query.get('q')] || [] } })
    }
    const { variables, extensions } = JSON.parse(options.body)
    if (hash && extensions.persistedQuery.sha256Hash !== hash) return log.push('old') && json('Invalid query hash', 412)
    log.push(variables.uri + (variables.offset ? '+' + variables.offset : ''))
    const items = tracks.slice(variables.offset, variables.offset + variables.limit)
    return json({ data: { albumUnion: { tracksV2: { totalCount: tracks.length, items } } } })
  }
  return { log, ...streams.createStreams(request) }
}

test('finds the recording, prefers the same album and gives all its songs', async () => {
  const { lookup, log } = spotify({
    songs: [hit(id('x'), 'Best Of'), hit(id('y'), 'Record'), hit(id('z'), 'Record', 540)],
    tracks: [track('Song', '1234567'), track('1999', '0', 253), track('Deep Cut', '1204', 3662)],
  })
  assert.deepEqual(await lookup('GBABC2500001', 181, 'record'), {
    count: 1234567,
    rows: [
      ['Song', 180, 1234567],
      ['1999', 253, null],
      ['Deep Cut', 3662, 1204],
    ],
  })
  assert.deepEqual(log, ['token', 'isrc:GBABC2500001', 'spotify:album:' + id('y')])
})
test('unknown recordings and other lengths are misses, not guesses', async () => {
  assert.deepEqual(await spotify().lookup('GBABC2500001', 180), { count: null, rows: [] })
  const other = spotify({ songs: [hit(id('x'), 'Record', 420)] })
  assert.deepEqual(await other.lookup('GBABC2500001', 180), { count: null, rows: [] })
  assert.equal(await other.lookup('../album', 180), null)
  assert.equal(other.log.length, 2)
  // Two songs of one name: only the recording itself tells them apart.
  const songs = [hit(id('x'), 'Record')]
  const twice = spotify({ songs, tracks: [track('Song', '5000'), track('Song', '7000')] })
  assert.equal((await twice.lookup('GBABC2500001', 180)).count, null)
  const exact = spotify({ songs, tracks: [track('Song', '5000'), track('Song', '7000', 180, id('s'))] })
  assert.equal((await exact.lookup('GBABC2500001', 180)).count, 7000)
})
test('an album is found by its barcode, with a zero in front if needed', async () => {
  const { album } = spotify({ albums: { 'upc:0724384960650': [{ id: id('x') }] }, tracks: [track('Song', '5000')] })
  assert.deepEqual(await album('724384960650'), { count: null, rows: [['Song', 180, 5000]] })
  assert.deepEqual(await album('1724384960650'), { count: null, rows: [] })
  assert.equal(await album('x'), null)
})
test('an album is read once for all its songs, and a long one in parts', async () => {
  const tracks = Array.from({ length: 301 }, (_, i) => track('Song ' + i, '0'))
  const { lookup, log } = spotify({ songs: [hit(id('x'), 'Record')], tracks })
  for (let n = 0; n < 3; n++) assert.equal((await lookup('GBABC2500001', 180)).rows.length, 301)
  const read = log.filter((entry) => entry.startsWith('spotify:'))
  assert.deepEqual(read, ['spotify:album:' + id('x'), 'spotify:album:' + id('x') + '+300'])
  assert.equal(log.filter((entry) => entry === 'token').length, 1)
})
test('a query Spotify no longer knows is replaced by the current one', async () => {
  const hash = 'f'.repeat(64)
  const { lookup, log } = spotify({ songs: [hit(id('x'), 'Record')], tracks: [track('Song', '5000')], hash })
  assert.equal((await lookup('GBABC2500001', 180)).count, 5000)
  assert.equal(log.filter((entry) => entry === 'old').length, 1)
})
test('when Spotify limits requests or fails, it is left alone', async () => {
  const { lookup, log } = spotify({ limited: true })
  for (let n = 0; n < 4; n++) assert.equal(await lookup('GBABC2500001'), null)
  assert.deepEqual(log, ['token', 'limited'])
  let asked = 0
  const offline = streams.createStreams(async () => {
    asked++
    throw Error('offline')
  })
  for (let n = 0; n < 4; n++) assert.equal(await offline.lookup('GBABC2500001'), null)
  assert.equal(asked, 2)
})
