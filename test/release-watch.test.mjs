import test from 'node:test'
import assert from 'node:assert/strict'
import { findNew, isRecent, isReleaseTime, remember } from '../src/release-watch.js'

const at = (time) => Date.parse(time)
const NOW = at('2026-12-28T10:05:00Z')
const albums = (...ids) => ids.map((id) => ({ id, date: '2020-01-01T00:00:00.000Z' }))

test('looks around midnight on the Line Islands, and midnight and noon in New York', () => {
  for (const time of ['09:58', '10:00', '10:45', '11:14', '04:58', '05:00', '06:14', '16:58', '17:00', '18:14']) {
    assert.equal(isReleaseTime(at(`2026-12-27T${time}:00Z`)), true, time)
  }
  for (const time of ['09:57', '11:15', '04:57', '06:15', '16:57', '18:15']) {
    assert.equal(isReleaseTime(at(`2026-12-27T${time}:00Z`)), false, time)
  }
})

test('follows summer time in New York', () => {
  assert.equal(isReleaseTime(at('2026-07-03T04:00:00Z')), true)
  assert.equal(isReleaseTime(at('2026-07-03T05:30:00Z')), false)
  assert.equal(isReleaseTime(at('2026-07-03T16:00:00Z')), true)
})

test('an artist’s first list has nothing new, later ones do', () => {
  let seen = remember({ 1: albums('a', 'b') }, {})
  assert.deepEqual(findNew({ 1: albums('a', 'b'), 2: albums('x') }, seen, NOW), [])
  seen = remember({ 2: albums('x') }, seen)
  // A deluxe can be anywhere in the list, as it may have an old date.
  assert.deepEqual(findNew({ 1: albums('a', 'c', 'b'), 2: albums('c', 'x') }, seen, NOW), ['c'])
})

test('except for what came out in the last days', () => {
  const list = [{ id: 'new', date: '2026-12-28T00:00:00.000Z' }, { id: 'dateless' }, ...albums('old')]
  assert.deepEqual(findNew({ 1: list }, {}, NOW), ['new'])
  assert.deepEqual(findNew({ 1: list }, remember({ 1: list }, {}), NOW), [])
})

test('an artist without albums can have a first one', () => {
  assert.deepEqual(findNew({ 1: albums('a') }, remember({ 1: [] }, {}), NOW), ['a'])
})

test('one that failed is new again, and one that went and came back is not', () => {
  const seen = remember({ 1: albums('a', 'b') }, remember({ 1: albums('a', 'c') }, {}), ['b'])
  assert.deepEqual(findNew({ 1: albums('a', 'b', 'c') }, seen, NOW), ['b'])
})

test('old albums that were delivered again are not new', () => {
  const now = at('2026-12-27T10:00:00Z')
  assert.equal(isRecent({ DIGITAL_RELEASE_DATE: '2010-01-01', ORIGINAL_RELEASE_DATE: '2010-01-01' }, now), false)
  assert.equal(isRecent({ DIGITAL_RELEASE_DATE: '2026-12-28', ORIGINAL_RELEASE_DATE: '2024-01-01' }, now), true)
  assert.equal(isRecent({}, now), true)
})
