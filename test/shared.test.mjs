// The code in shared/, which Verse for Android has a copy of.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lyricsVerdict } from '../shared/cache.js'
import { creditedPeople } from '../shared/credits.js'
import { bestLyrics, normalizeDeezer } from '../shared/deezer.js'
import { bracketsAsBackground, prepare, unwrapPart } from '../shared/rows.js'
import { DEFAULTS, lyricsStyle } from '../shared/settings.js'
import { lookup as find, normalize } from '../shared/spicy.js'
import { lineEnd, liveLines, wordStates } from '../shared/timing.js'
import { createTranslations, withLrcRed } from '../shared/translations.js'

const ID = (c) => c.repeat(22)
const word = (text, at, end) => ({ text, at, end })
const content = (text = 'hi') => [{ Lead: { Syllables: [{ Text: text, StartTime: 1, EndTime: 2 }] } }]
/** A client that answers from `routes`, by Spicy ID or `search`. */
function client(routes) {
  const asked = []
  const answer = async (name, value) => {
    asked.push(name)
    if (value instanceof Error) throw value
    if (typeof value === 'number') throw { status: value }
    if (!value) throw { status: 404 }
    return value
  }
  return { asked, search: (params) => answer(params, routes.search), getLyrics: (id) => answer(id, routes[id]) }
}
const lookup = (track, client) => find(track, client, { no_key: 'key', 401: 'rejected the key', 403: 'denied' })
const exact = (id, more = {}) => ({ id, tier: 'exact', duration: 200, ids: {}, ...more })
const song = { title: 'A & B', artist: 'C', duration: 200, isrc: 'usabc2400001' }

test('normalize: words, stacked backgrounds, opposite, translation', () => {
  const data = normalize({
    source: 'apple_music',
    SongWriters: ['A', 3, ' '],
    Content: [
      { Type: 'Interlude', StartTime: 0 },
      {
        OppositeAligned: true,
        Lead: {
          StartTime: 1,
          EndTime: 3,
          TranslatedText: 'hola',
          Syllables: [
            { Text: 'hel', StartTime: 1, EndTime: 1.5, IsPartOfWord: true },
            { Text: 'lo', StartTime: 1.5, EndTime: 2 },
            { Text: 'you', StartTime: 2, EndTime: 3 },
          ],
        },
        Background: [
          { Text: '(one)', StartTime: 2, EndTime: 3 },
          { Text: '(two)', StartTime: 2.1, EndTime: 3 },
          { Text: '' },
        ],
      },
    ],
  })
  const [row] = data.rows
  assert.equal(row.text, 'hello you')
  assert.equal(row.bg.text, '(one)')
  assert.deepEqual(
    row.stack.map((p) => p.text),
    ['(two)'],
  )
  assert.equal(row.opposite, true)
  assert.equal(row.translation, 'hola')
  assert.deepEqual(data.writers, ['A'])
})

test('lookup: a community sync wins', async () => {
  const c = client({
    search: {
      results: [exact(ID('a')), exact(ID('b')), exact(ID('c'), { duration: 300 }), { id: ID('d'), tier: 'fuzzy' }],
    },
    [ID('a')]: { source: 'apple_music', Content: content() },
    [ID('b')]: { source: 'spicy_lyrics', Content: content('spicy') },
  })
  const data = await lookup(song, c)
  assert.equal(data.rows[0].text, 'spicy')
  assert.equal(data.spotify, ID('b'))
  // The Deezer ISRC goes second when no match confirms it.
  assert.deepEqual(c.asked, [{ title: 'A & B', artist: 'C', duration: 200 }, ID('a'), 'USABC2400001', ID('b')])
})

test('lookup: at most five lyrics requests, then the fallback', async () => {
  const c = client({
    search: { results: [...'abcdefgh'].map((x) => exact(ID(x))) },
    [ID('a')]: { source: 'apple_music', Content: content() },
  })
  const data = await lookup(song, c)
  assert.equal(data.source, 'apple_music')
  assert.equal(c.asked.length, 6)
})

test('lookup: keeps what it has when a later request fails', async () => {
  const c = client({
    search: { results: [exact(ID('a')), exact(ID('b'))] },
    [ID('a')]: { source: 'apple_music', Content: content() },
    USABC2400001: 429,
  })
  assert.equal((await lookup(song, c)).source, 'apple_music')
})

test('lookup: text without times, when there is no sync', async () => {
  const lines = ['', 'One ', 'Two', '', 'Three', ''].map((Text) => ({ Text }))
  const still = { Type: 'Static', Lines: lines, SongWriters: ['W'], source: 'apple_music' }
  const search = { results: [exact(ID('a')), exact(ID('b'))] }
  const only = await lookup({ ...song, isrc: '' }, client({ search, [ID('a')]: still }))
  assert.deepEqual(only.lines, ['One', 'Two', '', 'Three'])
  assert.deepEqual([only.missing, only.rows, only.writers, only.source], [true, undefined, ['W'], 'apple_music'])
  // It is shown, unless anybody has a sync, and never kept.
  const none = async () => ({ rows: [] })
  const shown = await bestLyrics(none, Promise.resolve(only))
  assert.deepEqual([shown.lines, shown.source], [only.lines, 'apple_music'])
  assert.deepEqual([lyricsVerdict(null, shown), lyricsVerdict({ source: 'deezer' }, shown)], ['keep', 'keep'])
  const deezer = await bestLyrics(
    async () => ({ rows: [{ at: 1, text: 'x' }], source: 'deezer' }),
    Promise.resolve(only),
  )
  assert.deepEqual([deezer.source, deezer.lines], ['deezer', undefined])
  // A sync of another release goes first, and so does the choice of sources.
  const synced = { source: 'apple_music', Content: content() }
  const both = await lookup({ ...song, isrc: '' }, client({ search, [ID('a')]: still, [ID('b')]: synced }))
  assert.deepEqual([both.rows.length, both.lines], [1, undefined])
  const off = await find({ ...song, isrc: '' }, client({ search, [ID('a')]: still }), {}, ['spicy'])
  assert.equal(off.lines, undefined)
  // Found before the service failed.
  const failed = await lookup({ ...song, isrc: '' }, client({ search, [ID('a')]: still, [ID('b')]: 503 }))
  assert.deepEqual([failed.failed, failed.lines.length], [true, 4])
  assert.equal(normalize({ Type: 'Static', Lines: [{ Text: ' ' }, {}] }).lines, undefined)
})
test('lookup: messages', async () => {
  const say = async (search, more) => (await lookup({ ...song, isrc: '' }, client({ search, ...more }))).message
  assert.match(await say(401), /rejected the key/)
  assert.match(await say(403), /denied/)
  for (const down of [429, 500, Object.assign(Error(), { code: 'offline' })]) assert.equal(await say(down), '')
  assert.match(await say({ results: [] }), /No exact track match/)
  assert.match(await say({ results: [exact(ID('a'))] }), /No sync found/)
  const noKey = { search: () => Promise.reject({ code: 'no_key' }) }
  assert.equal((await lookup(song, noKey)).problem, 'no_key')
})

test('Deezer lyrics: timed words, spaces, writers', () => {
  const w = (word, start) => ({ word, start, end: start + 200 })
  const data = normalizeDeezer({
    writers: 'A B, C D',
    synchronizedLines: [
      { line: 'Hey you', milliseconds: 1000, duration: 900 },
      { line: '花火だ', milliseconds: 3000, duration: 900 },
    ],
    synchronizedWordByWordLines: [
      { words: [w('Hey', 1100), w('you', 1500)] },
      { words: [w('花火', 3100), w('だ', 3300)] },
    ],
  })
  assert.deepEqual(
    data.rows.map((r) => [r.at, r.end, r.text]),
    [
      [1.1, 1.7, 'Hey you'],
      [3.1, 3.5, '花火だ'],
    ],
  )
  assert.deepEqual(data.writers, ['A B', 'C D'])
})

test('bestLyrics: Spicy failing never keeps Deezer away', async () => {
  const own = { rows: [{ at: 1, text: 'own' }], source: 'deezer' }
  const early = []
  const best = (spicy, deezer = own, wait) =>
    bestLyrics(
      async () => deezer,
      Promise.resolve(spicy),
      (x) => early.push(x),
      wait,
    )
  const spicy = { rows: [{ at: 1, text: 'spicy' }], source: 'spicy_lyrics' }
  assert.equal(await best(spicy), spicy)
  assert.deepEqual(await best({ missing: true }), own)
  assert.deepEqual(await best({ unkeyed: true, message: 'key' }), { ...own, unkeyed: true })
  assert.deepEqual(await best({ failed: true, message: '' }), { ...own, partial: true })
  assert.deepEqual(await best({ failed: true, message: 'rejected' }), { ...own, partial: true })
  assert.equal((await best({ failed: true, message: 'rejected' }, { rows: [] })).message, 'rejected')
  assert.match((await best({ failed: true, message: '' }, { rows: [] })).message, /^No synced lyrics found/)
  assert.match((await best({ failed: true, message: '' }, null)).message, /connection/)
  const offline = bestLyrics(
    () => Promise.reject(Error()),
    Promise.resolve({ failed: true, message: '' }),
    () => {},
  )
  assert.match((await offline).message, /connection/)
  assert.equal(early.length, 0)
  // A slow answer: Deezer's meanwhile, then Spicy's.
  const slow = new Promise((resolve) => setTimeout(resolve, 60, spicy))
  assert.equal(
    await bestLyrics(
      async () => own,
      slow,
      (x) => early.push(x),
      10,
    ),
    spicy,
  )
  assert.deepEqual(early, [{ ...own, partial: true, early: true }])
  assert.equal(lyricsVerdict(null, early[0]), '')
  assert.equal(lyricsVerdict(spicy, early[0]), 'ignore')
})

test('Deezer lyrics: lines when words are missing or incomplete, or nothing', () => {
  const lines = [
    { line: 'One long line here', milliseconds: 1000, duration: 900 },
    { line: ' ', milliseconds: 2000, duration: 1 },
  ]
  const part = [{ words: [{ word: 'One', start: 1000, end: 1100 }] }]
  for (const words of [null, part]) {
    const { rows } = normalizeDeezer({ synchronizedLines: lines, synchronizedWordByWordLines: words })
    assert.deepEqual(rows, [{ at: 1, end: 1.9, text: 'One long line here', words: [], prefix: '' }])
  }
  assert.deepEqual(normalizeDeezer({}).rows, [])
  assert.deepEqual(normalizeDeezer(null).rows, [])
})

test('unwrapPart drops brackets around whole parts only', () => {
  assert.equal(unwrapPart({ text: '(wa,) (wa)' }).text, 'wa, wa')
  assert.equal(unwrapPart({ text: 'so (wa)' }).text, 'so (wa)')
  const joined = unwrapPart({ text: '(a)(b)', words: [word('(a)', 1, 2), word('(b)', 2, 3)] })
  assert.deepEqual([joined.text, ...joined.words.map((w) => w.text)], ['a b', 'a ', 'b'])
})

test('brackets move to the background, with their timing', () => {
  const row = bracketsAsBackground({
    text: 'pégate (Ahh yes)',
    words: [word('pégate ', 1, 2), word('(Ahh ', 2, 3), word('yes)', 3, 4)],
  })
  assert.equal(row.text, 'pégate')
  assert.equal(row.bg.text, 'Ahh yes')
  assert.deepEqual([row.bg.at, row.bg.end], [2, 4])
  assert.equal(bracketsAsBackground({ text: '(Power) All my', words: [] }).bg.text, 'Power')
  for (const text of [
    '(all of it)',
    '(all) (of it)',
    'girl(s)',
    'wait(ing) here',
    '(be)cause',
    'a (b (c) d',
    'a ( ) c',
  ])
    assert.equal(bracketsAsBackground({ text, words: [] }).bg, undefined)
})

test('brackets anywhere in a line, in order and with sensible punctuation', () => {
  const split = (text, source = 'apple_music') => {
    const [row] = prepare({ source, rows: [{ at: 1, end: 2, text, words: [] }] }, { brackets: true })
    return [row.text, row.bg?.text]
  }
  for (const [text, lead, back] of [
    [
      "Too much, bitch (Say what?), I don't flirt (What? What?)",
      "Too much, bitch, I don't flirt",
      'Say what? What? What?',
    ],
    [
      "Many flows (Many flows), like the '80s (Say what?), hold up",
      "Many flows, like the '80s, hold up",
      'Many flows, say what?',
    ],
    ['I got it (I got the do-), push it (On God)', 'I got it, push it', 'I got the do-, on God'],
    ['Slow (Ayy), told Patrick (Patrick)', 'Slow, told Patrick', 'Ayy, Patrick'],
    ['Go (yeah) now', 'Go now', 'Yeah'],
    ['Go, (yeah), now', 'Go, now', 'Yeah'],
    ['Go (yeah,) now (oh!) or never', 'Go, now or never', 'Yeah, oh!'],
    ['Ready? (yeah) Go! (go), go', 'Ready? Go! go', 'Yeah, go'],
    ['She said "go (go)" to me', 'She said "go" to me', 'Go'],
    ['(One), two (three).', 'two.', 'One, three'],
    ["Hey (i'm here), you (I'm here)", 'Hey, you', "I'm here, I'm here"],
    ['Sing, (la)', 'Sing', 'La'],
  ])
    assert.deepEqual(split(text), [lead, back], text)
  assert.deepEqual(split('A (Say what?), b (what), c (Oh)', 'spicy_lyrics'), ['A, b, c', 'Say what? what, Oh'])
})

test('brackets inside a line keep their word timing', () => {
  const words = [
    word('Flow ', 1, 2),
    word('(oh ', 2, 2.5),
    word('yeah), ', 2.5, 3),
    word('like ', 3, 4),
    word('(what?), ', 4, 5),
    word('hold', 5, 6),
  ]
  const row = bracketsAsBackground({ at: 1, text: 'Flow (oh yeah), like (what?), hold', words })
  assert.deepEqual(row.words, [word('Flow, ', 1, 2), word('like, ', 3, 4), word('hold', 5, 6)])
  assert.deepEqual(row.bg.words, [word('oh ', 2, 2.5), word('yeah, ', 2.5, 3), word('what?', 4, 5)])
  assert.deepEqual([row.text, row.bg.text, row.bg.at, row.bg.end], ['Flow, like, hold', 'oh yeah, what?', 2, 5])
  assert.equal(words[2].text, 'yeah), ')
})

test('capitals only in line syncs from Apple and Deezer', () => {
  const rows = () => [{ at: 1, end: 2, text: 'x', words: [], bg: { text: '(é so)', words: [] } }]
  const text = (source, brackets = true) => prepare({ source, rows: rows() }, { brackets })[0].bg.text
  assert.equal(text('apple_music'), 'É so')
  assert.equal(text('deezer'), 'É so')
  for (const source of ['spicy_lyrics', 'local', 'unknown']) assert.equal(text(source), 'é so')
  assert.equal(text('deezer', false), 'é so')
  // Deezer writes them in brackets on the line itself.
  const line = { at: 1, end: 2, text: 'Hello (hey you)', words: [] }
  assert.equal(prepare({ source: 'deezer', rows: [line] }, { brackets: true })[0].bg.text, 'Hey you')
  const timed = { ...line, words: [word('Hello ', 1, 1.4), word('(hey ', 1.4, 1.7), word('you)', 1.7, 2)] }
  assert.equal(prepare({ source: 'deezer', rows: [timed] }, { brackets: true })[0].bg.text, 'hey you')
  assert.equal(text('apple_music', false), 'é so')
})

test('interludes: intro and gaps of four seconds', () => {
  const rows = prepare(
    {
      rows: [
        { at: 5, end: 6, text: 'a' },
        { at: 9, end: 10, text: 'b' },
        { at: 14, end: 15, text: 'c' },
      ],
    },
    {},
  )
  assert.deepEqual(
    rows.map((r) => (r.gap ? [r.start, r.until] : r.text)),
    [[0, 5], 'a', 'b', [10, 14], 'c'],
  )
})

test('interlude dots are on the side of who sings next, or sang last', () => {
  const side = (...rows) =>
    prepare({ rows }, {})
      .filter((row) => row.gap)
      .map((row) => row.opposite)
  const left = { at: 5, end: 6, text: 'a' }
  const right = { at: 15, end: 16, text: 'b', opposite: true }
  assert.deepEqual(side(left, right), [false, true])
  assert.deepEqual(side(right, { at: 16, end: 20, text: '' }), [true, true])
})

test('a dash stays with the word it cuts off, however the sync splits them', () => {
  const texts = (...words) => {
    const row = {
      at: 1,
      end: 3,
      text: words.join(''),
      words: words.map((text, i) => ({ text, at: 1 + i, end: 2 + i })),
    }
    // Drawing the same lyrics again adds nothing.
    prepare({ rows: [row] }, {})
    const [{ text, words: out }] = prepare({ rows: [row] }, {}).filter((r) => !r.gap)
    return [text, ...out.map((word) => word.text)]
  }
  assert.deepEqual(texts('think ', 'a—'), ['think a\u2060—', 'think ', 'a\u2060—'])
  assert.deepEqual(texts('think ', 'a', '— ', 'do'), ['think a\u2060— do', 'think ', 'a', '\u2060— ', 'do'])
  assert.deepEqual(texts('a ', '— ', 'b'), ['a — b', 'a ', '— ', 'b'])
})

test('finish early: only the tail of the line speeds up', () => {
  const row = { start: 0, until: 4 }
  const words = [word('a', 0, 1), word('b', 1, 2), word('c', 2, 3), word('d', 3, 4)]
  const at = (t, early = 300) => {
    const fills = []
    wordStates(words, t, row, undefined, { early, glow: true }, (_w, fill, bloom) => fills.push([fill, bloom]))
    return fills.map(([fill]) => Math.round(fill))
  }
  assert.deepEqual(at(1.5), [100, 50, 0, 0]) // early words on their real time
  assert.deepEqual(at(2.5), [100, 100, 50, 0])
  assert.equal(at(3.7)[3], 100)
  assert.ok(at(3.7, 0)[3] === 70)
  assert.equal(lineEnd(row, 300), 3.7)
  assert.equal(lineEnd({ start: 0, until: 0.3 }, 300), 0.3 - 0.3 / 3)
  assert.equal(lineEnd({ ...row, gap: true }, 300), 4)
})

test('finish every line early: short lines, and parts over before the line', () => {
  const short = { start: 0, until: 0.6 }
  assert.ok(Math.abs(lineEnd(short, 300) - 0.4) < 1e-9)
  assert.ok(Math.abs(lineEnd(short, 300, true) - 0.3) < 1e-9)
  assert.ok(Math.abs(lineEnd({ start: 0, until: 0.3 }, 300, true) - 0.1) < 1e-9)
  assert.equal(lineEnd({ start: 0, until: 0.05 }, 300, true), 0.05)
  assert.equal(lineEnd({ ...short, gap: true }, 300, true), 0.6)

  // The background goes on until 6, long after the lead has ended.
  const fill = (row, last, t, all) => {
    let sung
    wordStates([word('a', 0, 2), last], t, row, undefined, { early: 300, all, duration: 4 }, (_w, x) => (sung = x))
    return Math.round(sung)
  }
  assert.equal(fill({ start: 0, until: 6 }, word('b', 2, 4), 3.7, false), 85)
  assert.equal(fill({ start: 0, until: 6 }, word('b', 2, 4), 3.7, true), 100)
  // The last line of a song, without an end.
  assert.equal(fill({ start: 0, until: Infinity }, { text: 'b', at: 2 }, 3.7, true), 100)
  assert.deepEqual(liveLines([short], 0.35, 300, true).until, Infinity)
})

test('liveLines: overlaps, gaps and the time of the next change', () => {
  const rows = [
    { start: 1, until: 3 },
    { start: 2, until: 5 },
    { start: 8, until: 9 },
  ]
  assert.deepEqual(liveLines(rows, 0, 0), { live: [], until: 1 })
  assert.deepEqual(liveLines(rows, 2.5, 0), { live: [0, 1], until: 3 })
  assert.deepEqual(liveLines(rows, 6, 0), { live: [1], until: 8 })
  // Skipping work until `until` never misses a change.
  let span = { live: null, until: -1 }
  for (let t = 0; t < 10; t += 0.013) {
    const now = liveLines(rows, t, 100)
    if (t >= span.until) span = now
    assert.deepEqual(span.live, now.live)
  }
})

test('translations and writers from lrc.red', () => {
  const found = Object.assign(
    [
      { at: 1, text: 'Hello, you!', translation: 'T1' },
      { at: 9, text: 'other', translation: 'T2' },
    ],
    { writers: ['W'] },
  )
  const data = {
    rows: [
      { at: 1.2, text: 'hello you' },
      { at: 9.5, text: 'differs' },
      { at: 20, text: 'none' },
    ],
    writers: [],
  }
  const merged = withLrcRed(data, found)
  assert.deepEqual(
    merged.rows.map((r) => r.translation),
    ['T1', 'T2', undefined],
  )
  assert.deepEqual(merged.writers, ['W'])
  assert.equal(merged.lrcRed, 'Translation')
  assert.equal(withLrcRed(data, found, { translations: false }).rows[0].translation, undefined)
  // Deezer's need no credit to lrc.red, but songwriters from there do.
  const own = Object.assign([...found], { writers: [], deezer: true })
  assert.equal(withLrcRed(data, own).lrcRed, undefined)
  own.writers = ['W']
  assert.equal(withLrcRed(data, own).lrcRed, 'Songwriters')
  // Without Deezer's translations, its own lyrics lose theirs and can have Apple's.
  const deezer = { source: 'deezer', rows: [{ at: 1, text: 'hello you', translation: 'D' }] }
  assert.equal(withLrcRed(deezer, found).rows[0].translation, 'D')
  assert.equal(withLrcRed(deezer, null, { deezerTranslations: false }).rows[0].translation, undefined)
  assert.equal(withLrcRed(deezer, found, { deezerTranslations: false }).rows[0].translation, 'T1')
})

test('translations: the closest line counts, and repeating the line is no translation', () => {
  const found = [
    { at: 1, text: 'Oh', translation: 'Oh!' },
    { at: 1.6, text: 'Bonjour', translation: 'Hello' },
    { at: 2.2, text: 'Rien' },
  ]
  const rows = [
    { at: 1, text: 'Oh' },
    { at: 1.7, text: 'Bon jour' },
    { at: 2.3, text: 'Rien du tout' },
  ]
  assert.deepEqual(
    withLrcRed({ rows }, found).rows.map((r) => r.translation),
    [undefined, 'Hello', undefined],
  )
})

test('translations: lines that are split differently', () => {
  const found = [
    { at: 1, text: 'Uno dos', translation: 'One two' },
    { at: 3, text: 'tres cuatro', translation: 'three four' },
    { at: 5, text: 'Cinco seis, siete ocho', translation: 'Five six, seven eight' },
    { at: 9, text: 'Bailamos (oye)', translation: 'We dance (hey)' },
    { at: 11, text: 'Bailamos', translation: 'We dance' },
    { at: 13, text: 'Adiós', translation: 'Goodbye' },
  ]
  const rows = [
    // Two lines in one, then one line in two.
    { at: 1.2, text: 'Uno dos, tres cuatro' },
    { at: 5.1, text: 'Cinco seis' },
    { at: 7, text: 'Siete ocho' },
    // Background vocals are part of the line on Deezer.
    { at: 9.2, text: 'Bailamos', bg: { text: 'oye' } },
    // Two at once: only what the row says.
    { at: 11, text: 'Bailamos ya' },
    { at: 13.2, text: 'Adyos' },
  ]
  assert.deepEqual(
    withLrcRed({ rows }, found).rows.map((r) => r.translation),
    ['One two three four', 'Five six, seven eight', undefined, 'We dance (hey)', 'We dance', 'Goodbye'],
  )
})

test('translations: a comma between lines that would run together', () => {
  const join = (...translations) => {
    const found = translations.map((translation, i) => ({ at: 1 + i, text: 'abc'[i].repeat(4), translation }))
    const rows = [{ at: 1, text: found.map((line) => line.text).join(' ') }]
    return withLrcRed({ rows }, found).rows[0].translation
  }
  for (const [parts, expected] of [
    [['A snail looked me in the eyes', "It's about to die"], "A snail looked me in the eyes, it's about to die"],
    [['How long has it been? Coming home', 'No one waits'], 'How long has it been? Coming home, no one waits'],
    [['One', 'Two', 'Three'], 'One, two, three'],
    // Names, I and other words keep their capital.
    [['Without you', 'I’m lost'], 'Without you, I’m lost'],
    [['Tell me', 'Maria'], 'Tell me, Maria'],
    [['Fly away', 'US'], 'Fly away, US'],
    [['Tonight', 'They’ll come'], 'Tonight, they’ll come'],
    [['She said “go”', '¿Qué?'], 'She said “go”, ¿Qué?'],
    // Already punctuated, going on, or in brackets.
    [['Where are you?', 'Here'], 'Where are you? Here'],
    [['Wait, ', 'Stop…', 'Now'], 'Wait, stop… Now'],
    [['I walked all the way', 'to your house'], 'I walked all the way to your house'],
    [['We dance', '(Hey)'], 'We dance (Hey)'],
    // One missing, and a script with another comma.
    [['One', undefined, 'Three'], 'One, three'],
    [['花火', '夜空'], '花火 夜空'],
  ])
    assert.equal(join(...parts), expected)
})

test('translations: Deezer is asked when lrc.red has none in the user’s language', async () => {
  const red = (translation, foreign) => Object.assign([{ at: 1, text: 'a', translation }], { writers: ['W'], foreign })
  const own = { rows: [{ at: 1, text: 'a', translation: 'Deezer' }] }
  const none = { rows: [{ at: 1, text: 'a' }] }
  const isrc = 'QZABC2400001'
  /** [the translation, was Deezer asked?, is the answer kept?] */
  const ask = async (status, parsed, deezer, id = '7') => {
    const ids = []
    const known = createTranslations(
      async () => ({ status }),
      async (id) => ids.push(id) && deezer,
      () => parsed,
    )
    const rows = await known.ask(isrc, id)
    return [rows?.[0].translation, ids.length > 0, known.has(isrc), rows?.writers]
  }
  assert.deepEqual(await ask(200, red('Apple'), own), ['Apple', false, true, ['W']])
  assert.deepEqual(await ask(200, red('', false), own), ['Deezer', true, true, ['W']])
  assert.deepEqual(await ask(200, red('Pomme', true), own), ['Deezer', true, true, ['W']])
  assert.deepEqual(await ask(200, red('Pomme', true), none), ['Pomme', true, true, ['W']])
  assert.deepEqual(await ask(404, null, own), ['Deezer', true, true, []])
  assert.deepEqual(await ask(404, null, none), [undefined, true, true, undefined])
  // Either one failing means asking again next time.
  assert.deepEqual(await ask(503, null, own), ['Deezer', true, false, []])
  assert.deepEqual(await ask(404, null, null), [undefined, true, false, undefined])
  // The user's own uploads are not on Deezer.
  assert.deepEqual(await ask(404, null, own, ''), [undefined, false, true, undefined])
})

test('lookup: a sync kept after a failure is marked partial, so it is not saved', async () => {
  const c = client({
    search: { results: [exact(ID('a')), exact(ID('b'))] },
    [ID('a')]: { source: 'apple_music', Content: content() },
    USABC2400001: 429,
  })
  const data = await lookup(song, c)
  assert.equal(data.partial, true)
  assert.equal(lyricsVerdict(null, data), '')
})

test('translations: one request per song, misses kept, failures not', async () => {
  const answers = {
    QZABC2400001: { status: 200, text: 'x' },
    QZABC2400002: { status: 404 },
    QZABC2400003: { status: 500 },
  }
  const asked = []
  const known = createTranslations(
    async (isrc) => asked.push(isrc) && answers[isrc],
    undefined,
    (text) => [text],
  )
  const [a, b] = await Promise.all([known.ask('QZABC2400001'), known.ask('QZABC2400001')])
  assert.deepEqual([a, b, asked.length], [['x'], ['x'], 1])
  assert.equal(await known.ask('QZABC2400002'), null)
  assert.equal(await known.ask('QZABC2400003'), null)
  assert.deepEqual([known.has('QZABC2400002'), known.has('QZABC2400003')], [true, false])
  assert.equal(await known.ask('not an isrc'), null)
  // Forgotten while under way: the late answer does not count.
  const late = known.ask('QZABC2400003')
  answers.QZABC2400004 = { status: 200, text: 'y' }
  const dropped = known.ask('QZABC2400004')
  known.forget('QZABC2400004')
  assert.equal(await dropped, null)
  assert.equal(known.has('QZABC2400004'), false)
  await late
})

test('duets: the second voice is away from the first', () => {
  const side = (align) => lyricsStyle({ ...DEFAULTS, align }, { Inter: [] }).duet
  assert.deepEqual(['Left', 'Center', 'Right'].map(side), ['right', 'right', 'left'])
})

test('credits: avatars, blank names, and no other pictures', () => {
  const url = 'https://spicylyrics.org/uid/1'
  const person = (more) => creditedPeople({ Uploader: { username: 'Ann', url, ...more } })[0]
  const avatar = 'https://cdn.discordapp.com/avatars/12/ab34.webp'
  const found = { role: 'Uploader', name: 'Ann', url, avatar: avatar + '?size=64' }
  assert.deepEqual(person({ avatar: avatar + '?size=256' }), found)
  // Someone's picture on one Discord server.
  for (const file of ['ab34.webp', 'a_ab34.gif']) {
    const onServer = 'https://cdn.discordapp.com/guilds/34/users/12/avatars/' + file
    assert.equal(person({ avatar: onServer + '?size=256' }).avatar, onServer + '?size=64')
  }
  for (const username of [undefined, '', ' ', '\u3164', '\u200b\u2800', '\u2060\u034f'])
    assert.equal(person({ username }).name, '', JSON.stringify(username))
  assert.equal(person({ username: ' 웃 ' }).name, ' 웃 ')
  for (const other of [
    undefined,
    5,
    'http' + avatar.slice(5),
    'https://evil.com/avatars/12/ab34.webp',
    avatar + '/../../../x',
  ])
    assert.equal(person({ avatar: other }).avatar, '', String(other))
  assert.deepEqual(creditedPeople({ Maker: { username: 'x', url: 'https://evil.com/' } }), [])
  assert.deepEqual(creditedPeople(undefined), [])
})
