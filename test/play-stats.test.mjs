import test from 'node:test'
import assert from 'node:assert/strict'
import { RANGE_NAMES, merge, newStats, readHistory, readStats, record, statFacts, totals } from '../src/play-stats.js'

const NOW = 1800000000000
const MINUTE = 60000
const HOUR = 60 * MINUTE
/** Songs as Deezer lists them, the latest first: [id, minutes ago, seconds long]. */
const listed = (...plays) =>
  plays.map(([id, ago, DURATION]) => ({
    SNG_ID: id,
    DURATION: String(DURATION),
    ADDED: (NOW - id * 24 * HOUR) / 1000,
    WHEN: (NOW - ago * MINUTE) / 1000,
  }))

test('listening: the dates in the history are found, whatever they are called', () => {
  const songs = listed([3, 5, 200], [1, 10, 100], [2, 15, 150])
  assert.deepEqual(readHistory(songs, NOW)[0], { id: '3', at: NOW - 5 * MINUTE, seconds: 200 })
  assert.equal(readHistory(songs, NOW).length, 3)
  for (const none of [[], [{ SNG_ID: 1, DURATION: 5 }], songs.map(({ WHEN: _, ...song }) => song)])
    assert.deepEqual(readHistory(none, NOW), [])
})

test('listening: the history counts once, and only what is new in it', () => {
  const stats = newStats(NOW)
  const first = readHistory(listed([1, 60, 100], [2, 70, 200], [2, 70, 200], [3, 90, 300]), NOW)
  merge(stats, first, NOW)
  merge(stats, first, NOW)
  assert.deepEqual(totals(stats), { plays: 3, seconds: 600 })
  assert.equal(stats.since, NOW - 90 * MINUTE)
  merge(stats, [{ id: '9', at: NOW - 5 * MINUTE, seconds: 60 }, ...first], NOW)
  assert.deepEqual(totals(stats), { plays: 4, seconds: 660 })
})

test('listening: a play timed here is not counted again from the history', () => {
  const stats = newStats(NOW)
  record(stats, { id: '1', start: NOW - 20 * MINUTE, seconds: 45 })
  record(stats, { id: '2', start: NOW - 18 * MINUTE, seconds: 10 }) // skipped
  assert.deepEqual(totals(stats), { plays: 1, seconds: 55 })
  const history = readHistory(listed([2, 18, 200], [1, 19, 200], [1, 90, 200]), NOW)
  merge(stats, history, NOW)
  assert.deepEqual(totals(stats), { plays: 2, seconds: 255 })
  assert.equal(stats.open.length, 0)
})

test('listening: a play that Deezer never lists still counts, once', () => {
  const stats = newStats(NOW)
  record(stats, { id: '-5', start: NOW - 5 * HOUR, seconds: 100 })
  merge(stats, [{ id: '1', at: NOW - HOUR, seconds: 50 }], NOW)
  assert.deepEqual([stats.open.length, totals(stats)], [0, { plays: 2, seconds: 150 }])
})

test('listening: what is played now is left for later', () => {
  const stats = newStats(NOW)
  record(stats, { id: '1', start: NOW - MINUTE, seconds: 40 })
  merge(stats, [{ id: '1', at: NOW - MINUTE, seconds: 200 }], NOW - 2 * MINUTE)
  assert.deepEqual([stats.open.length, totals(stats)], [1, { plays: 1, seconds: 40 }])
})

test('listening: without a history it adds up all the same', () => {
  const stats = newStats(NOW)
  for (let i = 0; i < 1000; i++) record(stats, { id: String(i), start: NOW + i * 3 * MINUTE, seconds: 120 })
  assert.equal(stats.open.length, 300)
  const since = 'Counted since ' + new Date(NOW).toLocaleDateString('en', { dateStyle: 'medium' })
  assert.deepEqual(statFacts(stats), [
    ['Tracks played', '1,000', since],
    ['Minutes listened', '2,000', since],
  ])
})

const DAY = 24 * HOUR
const plays = (...days) => days.map((ago, i) => ({ id: String(i + 1), at: NOW - ago * DAY, seconds: 60 }))

test('listening: each range has its own days', () => {
  const stats = newStats(NOW)
  merge(stats, plays(0, 6, 7, 13, 14, 27, 28, 181, 182, 364, 365), NOW + 1)
  record(stats, { id: '99', start: NOW, seconds: 60 })
  const counts = RANGE_NAMES.map((range) => totals(stats, range, NOW).plays)
  assert.deepEqual(counts, [12, 11, 9, 7, 5, 3, 2])
  assert.deepEqual(totals(readStats(JSON.stringify(stats)), 'Last 7 days', NOW), { plays: 3, seconds: 180 })
  assert.deepEqual([readStats(null), readStats('x'), readStats('{}')], [null, null, null])
})

test('listening: totals from before there were days get them from the history, once', () => {
  const old = JSON.stringify({ since: NOW - 20 * DAY, plays: 3, seconds: 100, until: NOW - 3 * DAY, open: [] })
  const stats = readStats(old)
  merge(stats, [], NOW)
  assert.equal(stats.undated, true)
  const history = plays(1, 3, 10, 20)
  for (let i = 0; i < 2; i++) merge(stats, history, NOW)
  assert.equal(stats.undated, undefined)
  assert.deepEqual(totals(stats, 'Last 7 days', NOW), { plays: 2, seconds: 120 })
  assert.deepEqual(totals(stats, 'All time', NOW), { plays: 4, seconds: 240 })
})
