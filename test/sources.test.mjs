import test from 'node:test'
import assert from 'node:assert/strict'
import { lyricsDue, lyricsVerdict } from '../shared/cache.js'
import { DEFAULTS } from '../shared/settings.js'
import { allSources, chooseLyrics, isSourceOn, sourcesFor } from '../shared/sources.js'
import { lookup } from '../shared/spicy.js'
import { lrcRedLyrics, withLrcRed } from '../shared/translations.js'
import { clean } from '../app/spicy.cjs'

const rows = [{ at: 1, text: 'a' }]
const community = { rows, source: 'spicy_lyrics', spotify: 'id' }
const viaSpicy = { rows, source: 'apple_music', spotify: 'id' }
const apple = { rows, source: 'apple_music', lrcRed: 'Lyrics' }
const own = { rows, source: 'deezer' }
const none = { rows: [] }
const missing = { missing: true, message: '', spotify: 'id' }

/** Chooses in this order. Gives what was chosen, who was asked, and what showed early. */
async function choose(order, answers = {}, more = {}) {
  const asked = []
  const early = []
  const ask = (who, fallback) => async (wanted) => {
    asked.push(wanted ? who + ':' + wanted.join('+') : who)
    const answer = who in answers ? answers[who] : fallback
    return answer instanceof Error ? Promise.reject(answer) : answer
  }
  const data = await chooseLyrics({
    order: order.split(' ').filter(Boolean),
    spicy: ask('spicy', missing),
    apple: ask('apple', none),
    deezer: ask('deezer', none),
    early: (each) => early.push(each),
    ...more,
  })
  return { data, asked, early }
}

test('sources: the order and which are on', () => {
  assert.deepEqual(sourcesFor(DEFAULTS), ['spicy', 'apple', 'deezer'])
  assert.deepEqual(allSources({ sources: 'deezer,nonsense,deezer' }), ['deezer', 'spicy', 'apple'])
  assert.deepEqual(allSources({}), ['spicy', 'apple', 'deezer'])
  const config = { sources: 'deezer,spicy,apple', sourcesOff: 'apple' }
  assert.deepEqual(sourcesFor(config), ['deezer', 'spicy'])
  assert.deepEqual([isSourceOn(config, 'apple'), isSourceOn(config, 'spicy')], [false, true])
  // For one song, also when it is off.
  assert.deepEqual(sourcesFor(config, 'apple'), ['apple', 'deezer', 'spicy'])
  assert.deepEqual(sourcesFor(config, 'nonsense'), ['deezer', 'spicy'])
})

test('sources: the first that has the song wins, and no more are asked than needed', async () => {
  const all = { spicy: community, apple, deezer: own }
  for (const [order, answers, source, expected] of [
    ['spicy apple deezer', all, 'spicy_lyrics', ['spicy:spicy+apple']],
    ['spicy apple deezer', { ...all, spicy: viaSpicy }, 'apple_music', ['spicy:spicy+apple']],
    ['spicy apple deezer', { ...all, spicy: missing }, 'apple_music', ['spicy:spicy+apple', 'apple']],
    ['spicy apple deezer', { deezer: own }, 'deezer', ['spicy:spicy+apple', 'apple', 'deezer']],
    ['spicy deezer apple', { ...all, spicy: viaSpicy }, 'deezer', ['spicy:spicy+apple', 'deezer']],
    ['spicy deezer apple', { spicy: viaSpicy }, 'apple_music', ['spicy:spicy+apple', 'deezer']],
    // Spicy Lyrics is only asked for the song's Spotify ID.
    ['deezer spicy apple', all, 'deezer', ['deezer', 'spicy:']],
    ['apple deezer spicy', all, 'apple_music', ['apple', 'spicy:']],
    ['apple deezer spicy', { deezer: own }, 'deezer', ['apple', 'spicy:apple+spicy', 'deezer']],
    ['deezer spicy apple', { spicy: community }, 'spicy_lyrics', ['deezer', 'spicy:spicy+apple']],
    ['spicy deezer', { deezer: own }, 'deezer', ['spicy:spicy', 'deezer']],
    ['deezer', all, 'deezer', ['deezer']],
  ]) {
    const { data, asked } = await choose(order, answers)
    assert.deepEqual([data.source, asked, data.partial], [source, expected, undefined], order)
    assert.equal(data.spotify, order === 'deezer' ? '' : 'id')
  }
})

test('sources: lyrics that are certain show before their Spotify ID is known', async () => {
  const { early, data } = await choose('deezer spicy', { deezer: own })
  assert.deepEqual(early, [{ ...own, partial: true, early: true, sure: true }])
  assert.deepEqual(data, { ...own, spotify: 'id' })
  // Not where that could ask for a click.
  const quiet = await choose('deezer spicy', { deezer: own }, { findId: false })
  assert.deepEqual([quiet.asked, quiet.early], [['deezer'], []])
})

test('sources: what stands in for a failed answer is not kept', async () => {
  const failed = { failed: true, message: '' }
  assert.equal((await choose('spicy apple deezer', { spicy: failed, apple })).data.partial, true)
  assert.equal((await choose('spicy deezer', { spicy: failed, deezer: own })).data.partial, true)
  // Nothing better could have come.
  assert.equal((await choose('apple spicy', { spicy: failed, apple })).data.partial, undefined)
  // The preferred one could not be asked, or one that is not preferred.
  assert.equal((await choose('deezer spicy', { deezer: null, spicy: community })).data.partial, true)
  assert.equal((await choose('apple deezer', { apple: Error(), deezer: own })).data.partial, true)
  assert.equal((await choose('spicy apple deezer', { apple: Error(), deezer: own })).data.partial, undefined)
  // Asked again once there is a key.
  assert.equal((await choose('spicy apple', { spicy: { unkeyed: true }, apple })).data.unkeyed, true)
})

test('sources: messages', async () => {
  const says = async (order, answers) => (await choose(order, answers)).data.message
  assert.match(await says(''), /sources are off/)
  assert.match(await says('spicy apple deezer'), /on Spicy Lyrics or Deezer/)
  assert.match(await says('apple'), /the sources you use/)
  assert.match(await says('deezer'), /the sources you use/)
  assert.match(await says('deezer', { deezer: null }), /connection/)
  assert.equal(await says('spicy', { spicy: { unkeyed: true, message: 'Add a key' } }), 'Add a key')
})

test('lookup: only the kinds wanted, best first', async () => {
  const id = (letter) => letter.repeat(22)
  const sources = { [id('a')]: 'spicy_lyrics', [id('b')]: 'other', [id('c')]: 'apple_music' }
  const calls = []
  const client = {
    search: async () => ({ results: Object.keys(sources).map((each) => ({ id: each, tier: 'exact' })) }),
    getLyrics: async (each) => {
      calls.push(each[0])
      return { source: sources[each], Content: [{ StartTime: 1, EndTime: 2, Text: 'x' }] }
    },
  }
  const find = async (...wanted) => {
    calls.length = 0
    const data = await lookup({ title: 't', artist: 'a' }, client, {}, wanted)
    return [data.source, calls.join('')]
  }
  assert.deepEqual(await find('spicy', 'apple'), ['spicy_lyrics', 'a'])
  assert.deepEqual(await find('apple', 'spicy'), ['apple_music', 'abc'])
  assert.deepEqual(await find('apple'), ['apple_music', 'abc'])
  assert.deepEqual(await find('spicy'), ['spicy_lyrics', 'a'])
  delete sources[id('c')]
  assert.deepEqual(await find('apple', 'spicy'), ['other', 'ab'])
  calls.length = 0
  const only = await lookup({ title: 't', artist: 'a' }, client, {}, [])
  assert.deepEqual([only.spotify, only.missing, calls.length], [id('a'), true, 0])
})

test('what the page wants of the server key’s lookup is checked', () => {
  const query = { id: 1, title: 't', artist: 'a' }
  assert.deepEqual(clean({ ...query, wanted: ['apple', '../x', 5, 'spicy'] }).wanted, ['apple', 'spicy'])
  assert.deepEqual(clean({ ...query, wanted: [] }).wanted, [])
  assert.equal(clean({ ...query, wanted: 'apple' }).wanted, undefined)
})

test('lrc.red’s lyrics: credited, not made by a model, translated only for the user', () => {
  const parsed = (foreign) => () => Object.assign([{ at: 1, text: 'a', translation: 'T' }], { foreign, writers: ['W'] })
  const answer = { status: 200, text: '<tt lrc:timing="Word">' }
  const data = lrcRedLyrics(answer, parsed(false))
  assert.deepEqual(
    [data.source, data.lrcRed, data.writers, data.rows[0].translation],
    ['apple_music', 'Lyrics', ['W'], 'T'],
  )
  assert.equal(withLrcRed(data, parsed(false)()).lrcRed, 'Lyrics')
  assert.equal(lrcRedLyrics(answer, parsed(true)).rows[0].translation, '')
  const none = () => assert.fail()
  assert.deepEqual(lrcRedLyrics({ status: 200, text: '<tt lrc:byModel="true" xmlns="x">' }, none), { rows: [] })
  assert.deepEqual(lrcRedLyrics({ status: 404, text: '' }, none), { rows: [] })
  assert.throws(() => lrcRedLyrics({ status: 503, text: '' }, none))
})

test('saved lyrics after the order changed', () => {
  const now = Date.now()
  const due = (source, order, saved) =>
    lyricsDue({ at: now, data: { source, spotify: '' }, order: saved }, true, now, order)
  assert.equal(due('deezer', ['spicy', 'apple', 'deezer']), false, 'from before orders were kept')
  assert.equal(due('spicy_lyrics', ['deezer', 'spicy']), true)
  assert.equal(due('spicy_lyrics', ['deezer', 'spicy'], 'deezer,spicy'), false, 'already looked')
  assert.equal(due('deezer', ['deezer', 'spicy']), false, 'the best there is')
  const saved = { source: 'spicy_lyrics' }
  assert.equal(lyricsVerdict(saved, own), 'keep')
  assert.equal(lyricsVerdict(saved, own, ['deezer', 'spicy']), 'replace')
})
