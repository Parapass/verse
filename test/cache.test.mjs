import test from 'node:test'
import assert from 'node:assert/strict'
import { LYRICS_SONGS, cachedLrcRed, createLyricsCache, lyricsDue, lyricsVerdict } from '../shared/cache.js'
import { createTranslations } from '../shared/translations.js'

// Without IndexedDB, as here, the cache keeps lyrics in memory. The database
// itself is exercised by checks/cache.cjs.
const DAY = 86400000
let now = 1e12
Date.now = () => now
const found = (text = 'Hello', more = {}) => ({ rows: [{ at: 1, text }], source: 'spicy_lyrics', ...more })
const plain = (value) => JSON.parse(JSON.stringify(value))

test('lyrics are kept until two weeks after the last check', async () => {
  const cache = createLyricsCache()
  await cache.put('1', 'X', found())
  now += 13 * DAY
  assert.equal(lyricsDue(await cache.get('1'), true), false)
  now += 2 * DAY
  const entry = await cache.get('1')
  assert.equal(lyricsDue(entry, true), true)
  assert.equal(entry.data.rows[0].text, 'Hello')
  await cache.update('1', { at: now })
  assert.equal(lyricsDue(await cache.get('1'), true), false)
})
test('Spicy Lyrics’ syncs are gone 30 days after they came, also when a check found nothing', async () => {
  const cache = createLyricsCache()
  await cache.put('1', 'X', found())
  await cache.put('own', 'X', found('Hi', { source: 'deezer' }))
  now += 20 * DAY
  await cache.update('1', { at: now })
  now += 9 * DAY
  assert.ok(await cache.get('1'))
  now += 2 * DAY
  assert.equal(await cache.get('1'), null)
  assert.ok(await cache.get('own'))
})
test('lyrics found without a key are due once there is one', () => {
  const entry = { at: now, data: found('Hi', { source: 'deezer', unkeyed: true }) }
  assert.equal(lyricsDue(entry, false), false)
  assert.equal(lyricsDue(entry, true), true)
})
test('Deezer’s lyrics from before their Spotify ID was kept are due once', () => {
  const entry = (more) => ({ at: now, data: found('Hi', { source: 'deezer', ...more }) })
  assert.equal(lyricsDue(entry(), true), true)
  assert.equal(lyricsDue(entry(), false), false)
  for (const spotify of ['', 'x']) assert.equal(lyricsDue(entry({ spotify }), true), false)
})
test('a clock set back does not keep lyrics for longer', () =>
  assert.equal(lyricsDue({ at: now + 9 * DAY, data: found() }, true), true))
test('only complete, found lyrics are kept, as they were before drawing', async () => {
  const cache = createLyricsCache(),
    data = found()
  await cache.put('1', '', { missing: true, message: 'No sync' })
  await cache.put('2', '', found('Half', { partial: true }))
  const saving = cache.put('3', '', data)
  data.rows[0].text = 'drawn'
  await saving
  assert.deepEqual([await cache.get('1'), await cache.get('2')], [null, null])
  assert.equal((await cache.get('3')).data.rows[0].text, 'Hello')
})
test('new lyrics replace, misses confirm, failures change nothing', () => {
  const spicy = found(),
    own = found('Hi', { source: 'deezer' })
  assert.equal(lyricsVerdict(null, spicy), 'replace')
  assert.equal(lyricsVerdict(own, spicy), 'replace')
  assert.equal(lyricsVerdict(own, own), 'replace')
  assert.equal(lyricsVerdict(spicy, own), 'keep')
  assert.equal(lyricsVerdict(spicy, { ...own, unkeyed: true }), 'ignore')
  assert.equal(lyricsVerdict(spicy, { missing: true }), 'keep')
  assert.equal(lyricsVerdict(spicy, { message: 'Rate limit' }), 'ignore')
  assert.equal(lyricsVerdict(spicy, found('Half', { partial: true })), 'ignore')
})
test('translations and writers from lrc.red stay with the song', async () => {
  const cache = createLyricsCache()
  await cache.put('1', 'X', found())
  assert.equal((await cache.get('1')).red, undefined)
  await cache.update('1', {
    red: Object.assign(
      [
        { at: 1, text: 'Hello', translation: 'Hola', words: [1] },
        { at: 2, text: 'x' },
      ],
      { writers: ['W'] },
    ),
  })
  await cache.put('1', 'X', found('Better'))
  const entry = await cache.get('1'),
    red = cachedLrcRed(entry)
  assert.equal(entry.data.rows[0].text, 'Better')
  assert.deepEqual(plain(red), [
    { at: 1, text: 'Hello', translation: 'Hola' },
    { at: 2, text: 'x' },
  ])
  assert.deepEqual(plain(red.writers), ['W'])
  await cache.put('1', 'Y', found())
  assert.equal((await cache.get('1')).red, undefined)
})
test('songs saved without a translation before Deezer was asked are asked for again', async () => {
  const translation = { at: 1, text: 'Hello', translation: 'Hola' }
  assert.equal(cachedLrcRed({ red: null }), undefined)
  assert.equal(cachedLrcRed({ red: { rows: [], writers: ['W'] } }), undefined)
  assert.equal(cachedLrcRed({ red: { rows: [translation], writers: [] } }).length, 1)
  const cache = createLyricsCache()
  await cache.put('1', 'X', found(), null)
  await cache.put('1', 'X', found('Better'))
  assert.equal(cachedLrcRed(await cache.get('1')), null)
  // With Deezer's turned off they are asked for again too, and once it is back on.
  const deezer = { rows: [translation], writers: [], deezer: true }
  assert.equal(cachedLrcRed({ red: deezer, redFrom: 2 }).deezer, true)
  assert.equal(cachedLrcRed({ red: deezer, redFrom: 2 }, false), undefined)
  const without = createLyricsCache(undefined, undefined, () => false)
  await without.put('1', 'X', found(), null)
  assert.equal(cachedLrcRed(await without.get('1'), false), null)
  assert.equal(cachedLrcRed(await without.get('1')), undefined)
})
test('the songs not heard for longest make room', async () => {
  const cache = createLyricsCache()
  for (let i = 0; i < LYRICS_SONGS; i++) await cache.put('s' + i, '', found())
  await cache.get('s0')
  await cache.put('new', '', found())
  assert.ok(await cache.get('s0'))
  assert.equal(await cache.get('s1'), null)
})
test('a database that fails is the same as none', async () => {
  const cache = createLyricsCache({
    open() {
      throw Error('denied')
    },
  })
  await cache.put('1', '', found())
  assert.ok(await cache.get('1'))
})

test('completed cache requests release their timeout handles', async (t) => {
  const active = new Set()
  t.mock.method(globalThis, 'setTimeout', () => {
    const id = {}
    active.add(id)
    return id
  })
  t.mock.method(globalThis, 'clearTimeout', (id) => active.delete(id))
  const cache = createLyricsCache()
  await cache.put('1', '', found())
  assert.ok(await cache.get('1'))
  assert.ok(setTimeout.mock.callCount() >= 2)
  assert.equal(active.size, 0)
})
test('translation working set keeps recent entries, including known misses', () => {
  const known = createTranslations(() => assert.fail())
  for (let i = 0; i < 32; i++) known.remember(i, [])
  known.remember(0, null)
  known.remember(32, [])
  assert.equal(known.get(0), null)
  assert.deepEqual([0, 1, 2, 32].map(known.has), [true, false, true, true])
})
test('all saved lyrics can be counted and deleted', async () => {
  const cache = createLyricsCache()
  await cache.put('1', 'X', found())
  await cache.put('2', 'X', found())
  assert.equal(await cache.count(), 2)
  assert.equal(await cache.clear(), true)
  assert.deepEqual([await cache.count(), await cache.get('1')], [0, null])
  await cache.put('1', 'X', found('New'))
  assert.equal((await cache.get('1')).data.rows[0].text, 'New')
})
