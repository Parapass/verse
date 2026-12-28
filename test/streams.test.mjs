import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import streams from '../app/streams.cjs'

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
function spotify({ songs = [], albums = {}, tracks = [], hash, limited, gone, file } = {}) {
  const log = []
  const request = async (url, options) => {
    assert.equal(options.credentials, 'omit')
    if (url.includes('/embed/')) return log.push('token') && new Response(EMBED)
    if (url.startsWith('https://open.spotify.com/album/'))
      return new Response('<script src="https://open.spotifycdn.com/cdn/build/web-player/web-player.0a1b.js">')
    if (url.includes('spotifycdn')) return new Response(`x("getAlbum","query","${hash}",null)`)
    assert.equal(options.headers.Authorization, 'Bearer guest')
    if (limited && url.includes('/search?')) return log.push('limited') && json({}, 429, { 'retry-after': '3600' })
    if (url.includes('/search?')) {
      const query = new URL(url).searchParams
      log.push(query.get('q'))
      return json({ tracks: { items: songs }, albums: { items: albums[query.get('q')] || [] } })
    }
    const { variables, extensions } = JSON.parse(options.body)
    if (hash && extensions.persistedQuery.sha256Hash !== hash) return log.push('old') && json('Invalid query hash', 412)
    if (gone) return log.push('gone') && json({ data: { albumUnion: {} } })
    log.push(variables.uri + (variables.offset ? '+' + variables.offset : ''))
    const items = tracks.slice(variables.offset, variables.offset + variables.limit)
    return json({ data: { albumUnion: { tracksV2: { totalCount: tracks.length, items } } } })
  }
  return { log, ...streams.createStreams(request, { file, saveDelay: 0 }) }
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

/** Spotify again and again, as after restarts of Deezer, with one file. */
function restarts(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'verse streams '))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const file = path.join(folder, 'Verse', 'play-counts.json')
  const saved = () => new Promise((done) => setTimeout(done, 20))
  return { file, start: (options) => spotify({ ...options, file }), saved }
}
const searches = (log) => log.filter((entry) => /^(isrc|upc):/.test(entry))
const DAY = 86400000

test('what searches found, or did not, is remembered after a restart', async (t) => {
  const { start, saved } = restarts(t)
  const options = {
    songs: [hit(id('x'), 'Record')],
    albums: { 'upc:0724384960650': [{ id: id('x') }] },
    tracks: [track('Song', '5000')],
  }
  const first = start(options)
  assert.equal((await first.lookup('GBABC2500001', 180)).count, 5000)
  await first.album('724384960650')
  await first.album('1724384960650')
  assert.equal(searches(first.log).length, 4)
  await saved()

  // The totals themselves are read again.
  const second = start({ ...options, tracks: [track('Song', '6000')] })
  assert.equal((await second.lookup('GBABC2500001', 180)).count, 6000)
  assert.deepEqual((await second.album('724384960650')).rows, [['Song', 180, 6000]])
  assert.deepEqual((await second.album('1724384960650')).rows, [])
  assert.deepEqual(second.log, ['token', 'spotify:album:' + id('x')])
})
test('a miss is looked for again after three days, and an album that is gone after one', async (t) => {
  const { file, start, saved } = restarts(t)
  const write = (age) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const found = [
      ['1724384960650', { at: Date.now() - age * DAY }],
      ['724384960650', { at: Date.now() - age * DAY, album: id('x') }],
    ]
    fs.writeFileSync(file, JSON.stringify({ waits: {}, found }))
  }
  write(2)
  const early = start({ gone: true })
  assert.deepEqual((await early.album('1724384960650')).rows, [])
  assert.deepEqual(searches(early.log), [])
  assert.equal(await early.album('724384960650'), null)
  await early.album('724384960650')
  assert.equal(searches(early.log).length, 2)
  await saved()
  write(4)
  const late = start()
  await late.album('1724384960650')
  assert.deepEqual(searches(late.log), ['upc:1724384960650'])
})
test('a pause Spotify asks for outlasts a restart, but known albums are still read', async (t) => {
  const { start, saved } = restarts(t)
  const options = { albums: { 'upc:1724384960650': [{ id: id('x') }] }, tracks: [track('Song', '5000')] }
  await start(options).album('1724384960650')
  await saved()
  const limited = start({ ...options, limited: true })
  assert.equal(await limited.lookup('GBABC2500001', 180), null)
  assert.deepEqual(limited.log, ['token', 'limited'])

  const next = start(options)
  for (let n = 0; n < 3; n++) assert.equal(await next.lookup('GBABC2500001', 180), null)
  assert.deepEqual((await next.album('1724384960650')).rows, [['Song', 180, 5000]])
  assert.deepEqual(next.log, ['token', 'spotify:album:' + id('x')])
})
test('a damaged or unwritable file does no harm', async (t) => {
  const { file, start } = restarts(t)
  fs.mkdirSync(file, { recursive: true })
  assert.deepEqual((await start().album('1724384960650')).rows, [])
  fs.rmdirSync(file)
  fs.writeFileSync(file, '{"found":')
  assert.deepEqual((await start().album('1724384960650')).rows, [])
})
