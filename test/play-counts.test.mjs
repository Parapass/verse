import test from 'node:test'
import assert from 'node:assert/strict'
import { createContext, runInContext } from 'node:vm'
import charts from '../app/charts.cjs'
import mods from '../app/mods.cjs'

const artist = 'a'.repeat(22)
const index = '<a href="/spotify/artist/' + artist + '_songs.html">One &amp; Two</a>'
function row(title, count) {
  return (
    '<tr><td class="text"><div><a href="https://open.spotify.com/track/' +
    'b'.repeat(22) +
    '" target="_blank">' +
    title +
    '</a></div></td><td>' +
    count +
    '</td><td>123</td></tr>'
  )
}

async function setup(t, pages, cache = [], key = null, directory = [], spotify = async () => null) {
  const requests = []
  const storage = new Map([['totals', cache]])
  const { script } = mods.scripts('examples/mods').find(({ file }) => file === 'play-counts.js')
  let stop,
    plays,
    closed = false
  const verse = {
    onStop: (fn) => (stop = fn),
    addTrackNumbers: (fn) => (plays = fn),
    storage,
    song: async (id) => ({ artist: 'One & Two', title: 'Test ' + id }),
  }
  const window = { verseLoadMod: (_, run) => run(verse) }
  const context = createContext({ window, location: { origin: 'https://www.deezer.com' }, setTimeout, clearTimeout })
  const loader = charts.attach(
    {
      isDestroyed: () => closed,
      executeJavaScript: async (code) => runInContext(code, context),
    },
    async (url, options) => {
      if (url.startsWith('https://datasets-server.huggingface.co/')) return Response.json({ rows: directory })
      requests.push([url, options.credentials, options.redirect])
      if (url.startsWith('https://spotify81.')) assert.equal(options.headers['x-rapidapi-key'], key)
      return new Response(pages[requests.length - 1] || '', { status: pages[requests.length - 1] ? 200 : 503 })
    },
    key,
    spotify,
  )
  runInContext(script, context)
  t.after(async () => {
    stop()
    closed = true
    void window.versePlayChart('stop')
    await loader
  })
  return { requests, verse, plays, storage, stop }
}

test('public charts match artist and song, sharing a single album lookup and keeping large lifetime totals', async (t) => {
  const { requests, plays } = await setup(t, [
    index,
    row('Test 1', '5,737,320,343') + row('Test 2', '0') + row('Test 3', '450') + row('Test 3', '451'),
  ])
  assert.deepEqual({ ...(await plays(['1', '2', '3', '4'])) }, { 1: 5737320343, 2: 0 })
  assert.deepEqual(requests, [
    ['https://kworb.net/spotify/artists.html', 'omit', 'error'],
    ['https://kworb.net/spotify/artist/' + artist + '_songs.html', 'omit', 'error'],
  ])
})
test('fresh cache needs no requests, stale totals survive an outage', async (t) => {
  const { requests, plays } = await setup(
    t,
    [],
    [
      ['1', { count: 42, at: Date.now() }],
      ['2', { count: 12, at: 0 }],
    ],
  )
  assert.deepEqual({ ...(await plays(['1'])) }, { 1: 42 })
  assert.equal(requests.length, 0)
  assert.deepEqual({ ...(await plays(['2'])) }, { 2: 12 })
  assert.equal(requests.length, 1)
})
test('unknown artists are skipped and new counts are saved on stop', async (t) => {
  const { verse, plays, storage, requests, stop } = await setup(t, [index, row('Test 2', '99,999'), '<html/>'])
  verse.song = async (id) => ({ artist: id === '2' ? 'one & two' : 'Other', title: 'Test 2' })
  assert.deepEqual({ ...(await plays(['1', '2'])) }, { 2: 99999 })
  stop()
  assert.equal(storage.get('totals')[0][1].count, 99999)
  assert.equal(requests.length, 3)
})
test('the desktop chart reader rejects arbitrary paths before fetching', async () => {
  for (const id of ['../other', 'https://example.org/', null, 123, '']) {
    assert.equal(await charts.readChart(id, () => assert.fail()), null)
  }
})
test('publishes saved rows before fetching, then adds fresh totals to the same batch', async (t) => {
  const { plays, requests } = await setup(t, [index, row('Test 2', '5,020')], [['1', { at: Date.now(), count: 501 }]])
  const updates = []
  const pending = plays(['1', '2'], (id, value) => updates.push([id, value]))
  assert.deepEqual(updates, [
    ['1', 501],
    ['2', 'Loading…'],
  ])
  assert.deepEqual({ ...(await pending) }, { 1: 501, 2: 5020 })
  assert.deepEqual(updates, [
    ['1', 501],
    ['2', 'Loading…'],
    ['2', 5020],
  ])
  assert.equal(requests.length, 2)
})
test('an unavailable chart backs off across batches', async (t) => {
  const { plays, requests } = await setup(t, [index])
  await assert.rejects(plays(['1', '2', '3', '4']), /Kworb/)
  await assert.rejects(plays(['5']), /Kworb/)
  assert.equal(requests.length, 2)
})

test('an uncharted artist uses the recording ID, sharing quota across releases', async (t) => {
  const { plays, verse, requests } = await setup(
    t,
    [index, '<html/>', '{"streams":3021}', '{"streams":0}'],
    [],
    'fixture',
  )
  verse.song = async (id) => ({
    artist: 'Unsigned artist',
    title: 'Demo',
    isrc: id === '3' ? 'GTABC2500002' : 'gt-abc-25-00001',
  })
  assert.deepEqual({ ...(await plays(['1', '2', '3'])) }, { 1: 3021, 2: 3021, 3: '<1,000' })
  assert.equal(requests.length, 4)
  assert.deepEqual(requests[2], [
    'https://spotify81.p.rapidapi.com/partner/track/count?isrc=GTABC2500001',
    'omit',
    'error',
  ])
})
test('no subscription or malformed ISRC never calls RapidAPI', async (t) => {
  for (const key of [null, 'fixture']) {
    const { plays, verse, requests } = await setup(t, [index], [], key)
    verse.song = async () => ({ artist: 'Unknown', title: 'Demo', isrc: key ? 'bad' : 'GTABC2500001' })
    assert.deepEqual({ ...(await plays(['9'])) }, {})
    assert.equal(requests.length, 2)
  }
})
test('a provider failure backs off and never fabricates a zero', async (t) => {
  const { plays, verse, requests } = await setup(t, [index], [], 'fixture')
  verse.song = async (id) => ({ isrc: 'GTABC250000' + id })
  await assert.rejects(plays(['1', '2']), /503/)
  assert.equal(requests.length, 2)
})
test('listener directory extends coverage without a key and caches pages across launches', async (t) => {
  const link = '<a href="artist/' + artist + '_songs.html">Underground</a>'
  const { verse, plays, requests, storage } = await setup(t, [
    index,
    index + '<a href="listeners2.html">Next</a>',
    link,
    row('Demo', '3,402'),
  ])
  verse.song = async () => ({ artist: 'Underground', title: 'Demo' })
  assert.deepEqual({ ...(await plays(['1', '2'])) }, { 1: 3402, 2: 3402 })
  assert.deepEqual(
    requests.map(([url]) => url.split('/').pop()),
    ['artists.html', 'listeners.html', 'listeners2.html', artist + '_songs.html'],
  )
  const reopened = await setup(t, [index, row('Demo', '3,404')])
  reopened.verse.song = verse.song
  for (const key of ['listeners:1', 'listeners:2']) reopened.storage.set(key, storage.get(key))
  assert.deepEqual({ ...(await reopened.plays(['3'])) }, { 3: 3404 })
  assert.equal(reopened.requests.length, 2)
})

test('small artists get public totals by title without a subscription, skipping unlisted songs', async (t) => {
  const html =
    '<p id="listrow-title-track-spotify:track:' +
    'c'.repeat(22) +
    '-0" aria-hidden="true"><span>One&#x27;s Song</span></p></span><div><span data-encore-id="text">4,109</span></div>'
  const { verse, plays, requests } = await setup(t, [index, '<html/>', html], [], null, [
    { row: { artist_name: 'Small Band', artist_id: artist } },
  ])
  verse.song = async (id) => ({ artist: 'Small Band', title: id === '1' ? 'One’s Song' : 'Deep Cut' })
  assert.deepEqual({ ...(await plays(['1', '2'])) }, { 1: 4109 })
  assert.deepEqual(requests.at(-1), ['https://open.spotify.com/artist/' + artist, 'omit', 'error'])
})
test('ambiguous artist names do not receive another artist’s plays', async (t) => {
  const row = { artist_name: 'Band', artist_id: artist }
  const { verse, plays, requests } = await setup(t, [index, '<html/>'], [], null, [
    { row },
    { row: { ...row, artist_id: 'c'.repeat(22) } },
  ])
  verse.song = async () => ({ artist: 'Band', title: 'Demo' })
  assert.deepEqual({ ...(await plays(['1'])) }, {})
  assert.equal(requests.length, 2)
})

test('retries a transient public page error once', async (t) => {
  const html =
    '<p id="listrow-title-track-spotify:track:' +
    'c'.repeat(22) +
    '-0"><span>Demo</span></p></span><div><span>1,234</span></div>'
  const { verse, plays, requests } = await setup(t, [index, '<html/>', null, html], [], null, [
    { row: { artist_name: 'Small Band', artist_id: artist } },
  ])
  verse.song = async () => ({ artist: 'Small Band', title: 'Demo' })
  assert.deepEqual({ ...(await plays(['1'])) }, { 1: 1234 })
  assert.equal(requests.length, 4)
})

const song = (id, more) => ({ id, artist: 'Band', album: 'Record', title: 'Song ' + id, duration: 100, ...more })
test('one Spotify album page fills the whole album, and misses lose their loading text', async (t) => {
  const asked = []
  const { verse, plays } = await setup(t, [index], [], null, [], async (query) => {
    asked.push(query)
    return query[0] === 'GBABC2500004'
      ? { count: null, rows: [] }
      : {
          count: 10,
          rows: [
            ['Song 1', 101, 10],
            ['Song 2', 100, 20],
            ['Song 3', 300, 30],
          ],
        }
  })
  // The third has the length of another version, so it is looked up by itself.
  verse.song = async (id) => song(id, { isrc: 'GB-ABC-25-0000' + id })
  const updates = []
  const found = await plays(['1', '2', '3', '4'], (...update) => updates.push(update))
  assert.deepEqual({ ...found }, { 1: 10, 2: 20, 3: 10 })
  assert.deepEqual(asked, [
    ['GBABC2500001', 100, 'Record'],
    ['GBABC2500003', 100, 'Record'],
    ['GBABC2500004', 100, 'Record'],
  ])
  assert.deepEqual(new Map(updates).get('4'), '')
  assert.equal(updates.filter(([, value]) => value === 'Loading…').length, 4)
})
test('a recording missing from search is found through another song of its album', async (t) => {
  const asked = []
  const { verse, plays } = await setup(t, [index, row('un &lt;3', '7')], [], null, [], async ([isrc]) => {
    asked.push(isrc)
    if (isrc !== 'GBABC2500001') return { count: null, rows: [] }
    return {
      count: 10,
      rows: [
        ['Song 1', 100, 10],
        ['Song 2 (feat. Guest)', 101, 20],
        ['Song 3 (Live)', 100, 30],
      ],
    }
  })
  // The first song is known from Kworb, so nothing else opens the album.
  verse.song = async (id) =>
    song(id, { isrc: 'GBABC250000' + id, ...(id === '1' && { artist: 'One & Two', title: 'un <3' }) })
  const same = { artist: 'One & Two' }
  const plain = verse.song
  verse.song = async (id) => ({ ...(await plain(id)), ...same })
  assert.deepEqual({ ...(await plays(['1', '2', '3'])) }, { 1: 7, 2: 20 })
  assert.deepEqual(asked, ['GBABC2500002', 'GBABC2500001', 'GBABC2500003'])
})
test('one search by barcode finds the whole album, and a failed search is not repeated', async (t) => {
  const asked = []
  let known = true
  const { verse, plays } = await setup(t, [index], [], null, [], async (query) => {
    asked.push(query.slice(0, 2).join(' '))
    return {
      count: null,
      rows:
        known && query[0] === 'upc'
          ? [
              ['Song 1', 100, 10],
              ['Song 2', 100, 20],
            ]
          : [],
    }
  })
  verse.song = async (id) =>
    song(id, { isrc: 'GBABC250000' + id, albumId: '5', ...(id > 2 && { album: 'Other', albumId: '6' }) })
  verse.album = async (id) => ({ upc: id === '5' ? '012345678901' : '' })
  assert.deepEqual({ ...(await plays(['1', '2'])) }, { 1: 10, 2: 20 })
  assert.deepEqual(asked.splice(0), ['upc 012345678901'])
  known = false
  assert.deepEqual({ ...(await plays(['3', '4', '5'])) }, {})
  assert.deepEqual(asked, ['GBABC2500003 100', 'GBABC2500004 100', 'GBABC2500005 100'])
})
test('a song that is not on the album found by barcode is searched for by itself', async (t) => {
  const asked = []
  const { verse, plays } = await setup(t, [index], [], null, [], async (query) => {
    asked.push(query[0])
    return query[0] === 'upc'
      ? { count: null, rows: [['Song 1', 100, 10]] }
      : { count: 20, rows: [['Song 2', 100, 20]] }
  })
  verse.song = async (id) => song(id, { isrc: 'GBABC250000' + id, albumId: '5' })
  verse.album = async () => ({ upc: '012345678901' })
  assert.deepEqual({ ...(await plays(['2', '1'])) }, { 1: 10, 2: 20 })
  assert.deepEqual(asked, ['upc', 'GBABC2500002'])
})
test('songs that Spotify gave no answer for are asked again later', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let working = false
  const { verse, plays } = await setup(t, [index], [], null, [], async () => (working ? { count: 10, rows: [] } : null))
  verse.song = async (id) => song(id, { isrc: 'GB-ABC-25-0000' + id })
  const updates = new Map()
  // Unlike in a chart, nothing else has this artist.
  await plays(['1'], (id, value) => updates.set(id, value)).catch(() => {})
  assert.equal(updates.get('1'), '')
  working = true
  await new Promise(setImmediate)
  t.mock.timers.tick(75000)
  for (let i = 0; i < 20 && updates.get('1') !== 10; i++) await new Promise(setImmediate)
  assert.equal(updates.get('1'), 10)
})
