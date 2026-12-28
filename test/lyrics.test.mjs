import renderer from '../app/renderer.cjs'
import { Script } from 'node:vm'
import test from 'node:test'
import assert from 'node:assert/strict'
import { lookup as find } from '../shared/spicy.js'
import { MESSAGES, clientKey, fetchLyrics, validKey } from '../src/lookup.js'

const lookup = (track, client) => find(track, client, MESSAGES)
const track = { title: 'Demo', artist: 'Example', duration: 120 }
const first = 'a'.repeat(22)
const next = 'b'.repeat(22)
const search = async () => ({ results: [{ id: first, tier: 'exact', variants: [{ id: next, duration: 120 }] }] })
const row = (source) => ({ source, Content: [{ StartTime: 2, Text: 'Example line' }] })

test('only publishable keys pass validation', () => {
  assert.ok(validKey('sl_pk_' + 'x'.repeat(24)))
  for (const value of ['sl_sk_' + 'x'.repeat(24), 'sl_pk_short', 'sl_pk_' + 'x.'.repeat(12), '123', ''])
    assert.ok(!validKey(value))
})

test('prefer community sync over earlier fallback', async () => {
  const data = await lookup(track, {
    search,
    getLyrics: async (id) => row(id === first ? 'apple_music' : 'spicy_lyrics'),
  })
  assert.equal(data.source, 'spicy_lyrics')
  assert.equal(data.rows[0].at, 2)
})

test('keep fallback when variant is unavailable', async () => {
  const data = await lookup(track, {
    search,
    getLyrics: async (id) => {
      if (id === next) throw { status: 404 }
      return row('apple_music')
    },
  })
  assert.equal(data.source, 'apple_music')
})

test('skip missing first release', async () => {
  const result = await lookup(track, {
    search,
    getLyrics: async (id) => {
      if (id === first) throw { status: 404 }
      return row('spicy_lyrics')
    },
  })
  assert.equal(result.source, 'spicy_lyrics')
})

test('report the Spotify ID a sync was found under', async () => {
  const found = await lookup(track, { search, getLyrics: async () => row('spicy_lyrics') })
  assert.equal(found.spotify, first)
})

test('report the Spotify ID without a sync, for Deezer’s lyrics', async () => {
  const none = async () => {
    throw { status: 404 }
  }
  assert.deepEqual([(await lookup(track, { search, getLyrics: none })).spotify], [first])
  const down = async () => {
    throw { status: 503 }
  }
  const failed = await lookup(track, { search, getLyrics: down })
  assert.deepEqual([failed.failed, failed.spotify], [true, first])
  // Not an exact match by name, but the same recording.
  const isrc = 'USABC2400001'
  const loose = async () => ({
    results: [
      { id: first, tier: 'partial', ids: { isrc: 'USABC2400002' } },
      { id: next, tier: 'partial', ids: { isrc } },
    ],
  })
  assert.equal((await lookup({ ...track, isrc }, { search: loose, getLyrics: none })).spotify, next)
  assert.equal((await lookup(track, { search: loose, getLyrics: none })).spotify, '')
})

test('built artifact excludes personal paths and embedded credentials', () => {
  const file = renderer()
  assert.doesNotMatch(file, /sl_sk_[A-Za-z0-9_-]{6,}|\/home\/para|wallet\.py|child_process/)
  new Script(file)
})

test('explain approval errors', async () => {
  const result = await lookup(track, {
    search: async () => {
      throw { code: 'not_approved', status: 403 }
    },
  })
  assert.match(result.message, /approval/)
})

test('Library key overrides local configuration without reading it', () => {
  globalThis.LIBRARY_KEY = 'sl_pk_' + 'a'.repeat(24)
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => assert.fail() } })
  assert.equal(clientKey(), globalThis.LIBRARY_KEY)
})

test('public preview never calls a personal server adapter', async (t) => {
  globalThis.LIBRARY_KEY = ''
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } })
  t.mock.method(globalThis, 'fetch', async () => {
    throw Error('offline')
  })
  const result = await fetchLyrics({ id: '1' })
  assert.match(result.message, /client key/)
})

test('build refuses a server secret', async () => {
  const { default: validate } = await import('../app/configure.cjs')
  assert.throws(() => validate('sl_sk_' + 'x'.repeat(12)))
  assert.doesNotMatch(renderer(), /wallet\.py|takeVersePersonal|child_process/)
})
