import test from 'node:test'
import assert from 'node:assert/strict'
import { createGate, sleep } from '../src/gate.js'

test('gate: waits only while the box is there', async () => {
  const gate = createGate()
  await gate.passed()
  gate.set(true)
  let done = false
  const waiting = gate.passed().then(() => (done = true))
  await sleep(20)
  assert.deepEqual([gate.shown(), done], [true, false])
  gate.set(false)
  await waiting
  assert.equal(gate.shown(), false)
})

test('gate: an answer has its time, without the time for the click', async () => {
  const gate = createGate()
  assert.equal(await gate.within(Promise.resolve(1), 50), 1)
  await assert.rejects(gate.within(Promise.reject(Error('no')), 50), /no/)
  await assert.rejects(gate.within(new Promise(() => {}), 30), /Timeout/)

  // The box is there for longer than an answer may take.
  let answer
  const slow = gate.within(new Promise((resolve) => (answer = resolve)), 60)
  gate.set(true)
  await sleep(150)
  gate.set(false)
  await sleep(20)
  answer('after the click')
  assert.equal(await slow, 'after the click')

  // After the click it can still take too long.
  gate.set(true)
  const never = gate.within(new Promise(() => {}), 30)
  setTimeout(() => gate.set(false), 60)
  await assert.rejects(never, /Timeout/)
})
