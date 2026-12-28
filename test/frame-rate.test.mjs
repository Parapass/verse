import test from 'node:test'
import assert from 'node:assert/strict'
import { createPacer } from '../src/frame-rate.js'

/** Updates in the second after the first, on a screen of `hz`. */
function updates(pacer, hz, rate, from = 0) {
  const step = 1000 / hz
  let count = 0
  const gaps = new Set()
  let last
  for (let i = Math.ceil(from / step); i * step < from + 2000;) {
    const now = i * step
    if (now >= from + 1000) {
      count++
      if (last !== undefined) gaps.add(i - last)
      last = i
    }
    // The first frame of the screen after the wait.
    i = Math.max(i + 1, Math.ceil((now + pacer.wait(now, rate)) / step))
  }
  assert.ok(gaps.size <= 1, 'uneven: ' + [...gaps])
  return count
}

test('lyrics update at the nearest even step of the screen', () => {
  const table = [
    [240, { 15: 15, 30: 30, 60: 60, 120: 120, 240: 240 }],
    [144, { 15: 14.4, 60: 72, 120: 144, 240: 144 }],
    [165, { 60: 55, 120: 165 }],
    [60, { 15: 15, 30: 30, 60: 60, 120: 60, 240: 60 }],
  ]
  for (const [hz, rates] of table) {
    for (const [rate, expected] of Object.entries(rates)) {
      const count = updates(createPacer(), hz, Number(rate))
      assert.ok(Math.abs(count - expected) <= 1, `${rate} on ${hz} Hz: ${count}`)
    }
  }
})
test('another screen is noticed, and a covered window is not taken for a slow one', () => {
  const pacer = createPacer()
  assert.ok(Math.abs(updates(pacer, 60, 120) - 60) <= 1)
  // Covered, the window gets a frame a second.
  for (let now = 31000; now < 39000; now += 1000) assert.equal(pacer.wait(now, 120), 0)
  pacer.skip()
  assert.ok(Math.abs(updates(pacer, 240, 120, 40000) - 120) <= 1)
})
