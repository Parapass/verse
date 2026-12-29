import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import exclusive from '../app/exclusive.cjs'

const chunk = (ms, value = 1) => Buffer.alloc(Math.round(44.1 * ms) * 8, value)

/** Stands in for pw-cat. */
function setup() {
  const told = []
  const runs = []
  const run = (_file, args) => {
    const child = new EventEmitter()
    child.stderr = new EventEmitter()
    child.written = 0
    child.stdin = Object.assign(new EventEmitter(), {
      writableLength: 1,
      write: (data) => (child.written += data.length),
      end: () => (child.ended = true),
    })
    child.kill = () => (child.killed = true)
    child.args = args
    child.exclusive = args.join(' ').includes('node.exclusive=true')
    child.fail = (text) => {
      child.stderr.emit('data', text)
      child.emit('exit', 1)
    }
    runs.push(child)
    return child
  }
  return { told, runs, output: exclusive.createOutput((message) => told.push(message), run) }
}

test('exclusive: holds a little sound back, then plays all of it alone', () => {
  const { told, runs, output } = setup()
  output.write(chunk(100))
  assert.equal(runs[0].written, 0)
  output.write(chunk(200))
  assert.equal(runs[0].written, chunk(100).length + chunk(200).length)
  assert.deepEqual(told, [{ type: 'open', alone: true }])
})

test('exclusive: shares a device that stays in use, and loses nothing', async () => {
  const { told, runs, output } = setup()
  output.write(chunk(100))
  for (let i = 0; i < 3; i++) {
    runs[i].fail('stream node 53 error: no target node available')
    output.write(chunk(100))
    await new Promise((done) => setTimeout(done, 100))
  }
  output.write(chunk(100))
  assert.deepEqual(
    runs.map((run) => run.exclusive),
    [true, true, true, false],
  )
  assert.equal(runs[3].written, chunk(100).length * 5)
  assert.deepEqual(told, [{ type: 'open', alone: false }])
  output.ended()
  output.write(chunk(300))
  runs[3].emit('exit', 0)
  assert.deepEqual([runs[3].ended, runs[4].exclusive], [true, true], 'asks again after the song')
})

test('exclusive: refused when it has already played something, it shares and loses nothing', () => {
  const { told, runs, output } = setup()
  output.write(chunk(300))
  output.write(chunk(100))
  runs[0].fail('stream node 53 error: no target node available')
  output.write(chunk(100))
  assert.deepEqual([runs.length, runs[1].exclusive], [2, false])
  assert.equal(runs[1].written, chunk(300).length + chunk(100).length * 2)
  assert.deepEqual(told.at(-1), { type: 'open', alone: false })
})

test('exclusive: gives up on a player that keeps failing late', () => {
  const { told, runs, output } = setup()
  for (let i = 0; i < 3; i++) {
    output.write(chunk(300))
    runs[i].fail('Host is down')
  }
  assert.equal(runs.length, 3)
  assert.deepEqual(told.at(-1), { type: 'failed' })
})

test('exclusive: an error never reaches Deezer, which would quit', () => {
  const port = Object.assign(new EventEmitter(), { start() {}, told: [], postMessage: (data) => port.told.push(data) })
  exclusive.connect(port, () => {
    throw Error('no')
  })
  port.emit('message', { data: new Float32Array(4) })
  assert.deepEqual(port.told, [{ type: 'failed' }])
})

test('exclusive: gives up without PipeWire', () => {
  const { told, runs, output } = setup()
  output.write(chunk(100))
  for (let i = 0; i < runs.length; i++) runs[i].fail('Host is down')
  assert.equal(runs.length, 3)
  assert.deepEqual(told, [{ type: 'failed' }])
})

test('exclusive: a seek drops the old sound, a stop plays it out', () => {
  const { runs, output } = setup()
  output.write(chunk(300))
  output.flush()
  runs[0].emit('exit', null)
  output.write(chunk(300))
  output.stop()
  runs[1].emit('exit', 0)
  assert.deepEqual([runs.length, runs[0].killed, runs[1].killed, runs[1].ended], [2, true, undefined, true])
})

test('exclusive: keeps up with the sound device', () => {
  const { told, runs, output } = setup()
  output.write(chunk(300))
  const before = runs[0].written
  runs[0].stdin.writableLength = 0
  output.write(chunk(20))
  assert.equal(runs[0].written - before, chunk(20).length, 'music is never repeated')
  output.write(chunk(20, 0))
  assert.equal(runs[0].written - before, chunk(20).length * 3, 'silence is')
  runs[0].stdin.writableLength = chunk(400).length
  output.write(chunk(20))
  assert.deepEqual(told.at(-1), { type: 'ahead' })
})

test('exclusive: takes only sound from the page', () => {
  assert.equal(exclusive.samples(new Float32Array(4)).length, 16)
  for (const data of [
    null,
    'x',
    {},
    new Float32Array(3),
    new Float32Array(0),
    new Float32Array(1e6),
    new Uint8Array(8),
  ])
    assert.equal(exclusive.samples(data), null)
})

test('exclusive: a song at another rate waits until the last one is over', () => {
  const { told, runs, output } = setup()
  output.write(chunk(300))
  output.setRate(44100)
  assert.equal(runs[0].ended, undefined)
  output.setRate(96000)
  output.write(chunk(300))
  output.write(chunk(300))
  assert.deepEqual([runs.length, runs[0].ended], [1, true])
  runs[0].emit('exit', 0)
  output.write(chunk(100))
  assert.equal(runs[1].written, chunk(300).length * 2 + chunk(100).length)
  assert.deepEqual(told.at(-1), { type: 'open', alone: true })
  assert.match(runs[1].args.join(' '), /--rate=96000 .*force-rate=96000/)
  assert.throws(() => output.setRate(12345))
})
