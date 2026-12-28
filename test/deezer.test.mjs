import test from 'node:test'
import assert from 'node:assert/strict'
import { askOnce, bestLyrics, normalizeDeezer } from '../shared/deezer.js'
import { lookup } from '../shared/spicy.js'
import { deezerLyrics } from '../src/lookup.js'

/** What is shown for Spicy's answer `data`, and what was shown before it. */
const best = (data, fetcher, early = () => {}, wait) =>
  bestLyrics(() => deezerLyrics('123', fetcher, 0), Promise.resolve(data), early, wait)

const plain = (value) => JSON.parse(JSON.stringify(value))
const word = (word, start) => ({ word, start, end: start + 200 })
const missing = { missing: true, message: 'No sync found on Spicy Lyrics.' }
const lines = [
  { line: 'Hey you', milliseconds: 1000, duration: 900 },
  { line: '花火だ', milliseconds: 3000, duration: 900 },
]

/** Answers like Deezer and keeps the requests. */
function deezer(lyrics, status = 200) {
  const calls = []
  const fetcher = async (url, options) => {
    calls.push({ url, ...options })
    const body = url.includes('/login/anonymous') ? { jwt: 'guest' } : { data: { track: { lyrics } } }
    return { ok: status === 200, status, json: async () => body }
  }
  return { calls, fetcher }
}

test('timed words get their spaces back, and writers are split', () => {
  const data = plain(
    normalizeDeezer({
      writers: 'A B, C D',
      synchronizedLines: lines,
      synchronizedWordByWordLines: [
        { words: [word('Hey', 1100), word('you', 1500)] },
        { words: [word('花火', 3100), word('だ', 3300)] },
      ],
    }),
  )
  assert.deepEqual(
    data.rows.map((r) => [r.at, r.end, r.text, r.words.length]),
    [
      [1.1, 1.7, 'Hey you', 2],
      [3.1, 3.5, '花火だ', 2],
    ],
  )
  assert.deepEqual(data.writers, ['A B', 'C D'])
})

test('translations go to timed words and lines alike', () => {
  const synchronizedLines = [
    { ...lines[0], lineTranslated: 'Hey, you!' },
    { ...lines[1], lineTranslated: 'Fireworks' },
  ]
  const synchronizedWordByWordLines = [
    { words: [word('Hey', 1100), word('you', 1500)] },
    { words: [word('花火', 3100), word('だ', 3300)] },
  ]
  for (const lyrics of [{ synchronizedLines }, { synchronizedLines, synchronizedWordByWordLines }]) {
    const { rows } = normalizeDeezer(lyrics)
    assert.deepEqual(
      rows.map((r) => r.translation),
      [undefined, 'Fireworks'],
    )
  }
})

test('one request serves the lyrics and their translations', async () => {
  let asked = 0
  const ask = askOnce(async (id) => ++asked && (id === '1' ? { rows: [{ text: 'a' }] } : null))
  const [a, b] = await Promise.all([ask('1'), ask('1')])
  assert.deepEqual([a, asked], [b, 1])
  assert.notEqual(a.rows[0], b.rows[0])
  // A failure is not kept.
  assert.equal(await ask('2'), null)
  assert.equal(await ask('2'), null)
  assert.equal(asked, 3)
})

test('incomplete words fall back to the timed lines', () => {
  const { rows } = plain(
    normalizeDeezer({ synchronizedLines: lines, synchronizedWordByWordLines: [{ words: [word('Hey', 1000)] }] }),
  )
  assert.deepEqual(
    rows.map((r) => [r.at, r.end, r.text, r.words.length]),
    [
      [1, 1.9, 'Hey you', 0],
      [3, 3.9, '花火だ', 0],
    ],
  )
})

test('Deezer fills in when Spicy Lyrics has no sync, as a guest and with only the ID', async () => {
  const { calls, fetcher } = deezer({ synchronizedLines: lines })
  const data = await best(missing, fetcher)
  assert.equal(data.source, 'deezer')
  assert.equal(data.rows.length, 2)
  assert.deepEqual(
    calls.map((c) => c.credentials),
    ['omit', 'omit'],
  )
  assert.deepEqual(JSON.parse(calls[1].body).variables, { id: '123' })
})

test('Deezer’s lyrics keep the Spotify ID that Spicy Lyrics found', async () => {
  const ask = (data) => best(data, deezer({ synchronizedLines: lines }).fetcher)
  assert.equal((await ask({ ...missing, spotify: 'x' })).spotify, 'x')
  assert.equal((await ask({ ...missing, spotify: '' })).spotify, '')
  assert.ok(!('spotify' in (await ask({ unkeyed: true }))))
})

test('Spicy syncs are left alone', async () => {
  const { calls, fetcher } = deezer({ synchronizedLines: lines })
  const data = { rows: [{ at: 1 }] }
  assert.equal(await best(data, fetcher), data)
  assert.equal(calls.length, 0)
})

test('Deezer stands in for any failure of Spicy, without being kept', async () => {
  for (const message of ['', 'Spicy Lyrics rejected the key.']) {
    const data = await best({ failed: true, message }, deezer({ synchronizedLines: lines }).fetcher)
    assert.deepEqual([data.source, data.partial, data.rows.length, data.message], ['deezer', true, 2, undefined])
  }
  const none = (message) => best({ failed: true, message }, deezer(null).fetcher)
  assert.match((await none('')).message, /^No synced lyrics found/)
  assert.equal((await none('Spicy Lyrics rejected the key.')).message, 'Spicy Lyrics rejected the key.')
})

test('while Spicy is slow, Deezer shows meanwhile', async () => {
  const spicy = { rows: [{ at: 1 }], source: 'spicy_lyrics' }
  const early = []
  const slow = new Promise((resolve) => setTimeout(resolve, 80, spicy))
  assert.equal(
    await bestLyrics(
      () => deezerLyrics('123', deezer({ synchronizedLines: lines }).fetcher),
      slow,
      (data) => early.push(data),
      10,
    ),
    spicy,
  )
  assert.deepEqual(
    early.map((d) => [d.source, d.early, d.partial]),
    [['deezer', true, true]],
  )
})

test('Deezer also stands in without a key, and says so', async () => {
  const none = { unkeyed: true, message: 'Add a key.' }
  const data = await best(none, deezer({ synchronizedLines: lines }).fetcher)
  assert.deepEqual([data.source, data.unkeyed, data.rows.length], ['deezer', true, 2])
  assert.equal((await best(none, deezer(null).fetcher)).message, none.message)
})

test('without Deezer lyrics, or without Deezer, there is a message', async () => {
  assert.match((await best(missing, deezer(null).fetcher)).message, /or Deezer/)
  assert.match((await best(missing, deezer(null, 500).fetcher)).message, /connection/)
  assert.match(
    (
      await bestLyrics(
        () => deezerLyrics('-5', () => assert.fail()),
        Promise.resolve(missing),
        () => {},
      )
    ).message,
    /or Deezer/,
    'an upload is not a connection problem',
  )
})

test('one failed request to Deezer is tried again', async () => {
  const { calls, fetcher } = deezer({ synchronizedLines: lines })
  let failures = 1
  const flaky = (url, options) => (failures-- > 0 ? Promise.reject(Error('offline')) : fetcher(url, options))
  assert.equal((await deezerLyrics('123', flaky, 0)).rows.length, 2)
  assert.equal(calls.filter(({ url }) => url.includes('pipe')).length, 1)
})

test('a lookup that failed is not marked missing', async () => {
  const track = { title: 'Demo', artist: 'Example' }
  assert.equal((await lookup(track, { search: async () => ({ results: [] }) })).missing, true)
  assert.equal(
    (
      await lookup(track, {
        search: async () => {
          throw { status: 429 }
        },
      })
    ).failed,
    true,
  )
})
