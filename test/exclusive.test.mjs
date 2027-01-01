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
  return { told, runs, run, output: exclusive.createOutput((message) => told.push(message), run) }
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

/** As pw-dump prints it. */
const node = (id, state, props) => ({ id, type: 'PipeWire:Interface:Node', info: { state, props } })
const link = (from, to) => ({
  type: 'PipeWire:Interface:Link',
  info: { 'output-node-id': from, 'input-node-id': to },
})
const DEVICES = [
  node(1, 'running', { 'node.name': 'dac', 'media.class': 'Audio/Sink' }),
  node(2, 'running', { 'node.name': 'hdmi', 'media.class': 'Audio/Sink' }),
  { type: 'PipeWire:Interface:Metadata', metadata: [{ key: 'default.audio.sink', value: { name: 'dac' } }] },
]

test('exclusive: names the apps on the device that Verse plays on', () => {
  const objects = [
    ...DEVICES,
    { id: 50, type: 'PipeWire:Interface:Client', info: { props: { 'application.name': 'mpv' } } },
    node(10, 'running', { 'node.name': 'Verse' }),
    node(11, 'running', { 'application.name': 'Firefox', 'application.process.binary': 'firefox' }),
    node(12, 'idle', { 'application.name': 'Chromium', 'application.process.binary': 'Discord' }),
    node(13, 'idle', { 'node.name': 'x', 'client.id': 50 }),
    node(14, 'running', { 'application.name': 'OBS' }),
    node(15, 'running', { 'application.name': 'Elsewhere' }),
    node(16, 'idle', { 'application.name': 'Firefox', 'application.process.binary': 'firefox' }),
    // Left and right have a link each.
    ...[10, 10, 11, 11, 12, 13, 16].map((id) => link(id, 1)),
    link(1, 14),
    link(15, 2),
  ]
  const expected = [
    { name: 'Firefox', playing: true, recording: false },
    { name: 'Chromium (Discord)', playing: false, recording: false },
    { name: 'mpv', playing: false, recording: false },
    { name: 'OBS', playing: true, recording: true },
  ]
  assert.deepEqual(exclusive.deviceUsers(objects), expected)
  // Not the default device, if Verse plays on another.
  const moved = objects.map((each) => (each.info?.['output-node-id'] === 10 ? link(10, 2) : each))
  assert.deepEqual(
    exclusive.deviceUsers(moved).map((user) => user.name),
    ['Elsewhere'],
  )
  // While Verse plays nothing, the default one.
  const paused = objects.filter((each) => each.info?.['output-node-id'] !== 10)
  assert.deepEqual(exclusive.deviceUsers(paused), expected)
  assert.deepEqual(exclusive.deviceUsers(DEVICES), [])
  assert.equal(exclusive.deviceUsers([]), null)
})

test('exclusive: tells the page who uses the device, also when that fails', async () => {
  const answers = [
    [null, JSON.stringify(DEVICES)],
    [Error('gone'), ''],
    [null, 'not JSON'],
  ]
  for (const [i, expected] of [[], null, null].entries()) {
    const port = Object.assign(new EventEmitter(), {
      start() {},
      told: [],
      postMessage: (data) => port.told.push(data),
    })
    exclusive.connect(port, undefined, () => exclusive.findUsers((_file, _args, _options, done) => done(...answers[i])))
    port.emit('message', { data: 'users' })
    await new Promise((done) => setTimeout(done))
    assert.deepEqual(port.told, [{ type: 'users', users: expected }])
  }
})

test('exclusive: plays on the device chosen, after the rest on the one before', () => {
  const { runs, output } = setup()
  const target = (run) => run.args.find((arg) => arg.startsWith('--target='))
  output.write(chunk(300))
  output.setDevice('')
  assert.deepEqual([runs[0].ended, target(runs[0])], [undefined, undefined])
  output.setDevice('hdmi')
  output.write(chunk(300))
  assert.deepEqual([runs.length, runs[0].ended], [1, true])
  runs[0].emit('exit', 0)
  assert.deepEqual([target(runs[1]), runs[1].exclusive], ['--target=hdmi', true])
  for (const name of [null, 5, 'a\nb', 'x'.repeat(201)]) assert.throws(() => output.setDevice(name))
})

test('exclusive: gives the device silence first when it changes its rate', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e6 })
  const { told, runs, output } = setup()
  const leads = () => told.filter(({ type }) => type === 'lead').length
  output.setLead(500)
  output.write(chunk(300))
  assert.equal(runs[0].written, chunk(500).length + chunk(300).length)
  assert.deepEqual(told.at(-1), { type: 'lead', ms: 500 })
  const again = (i, wait = 0) => {
    runs[i].emit('exit', 0)
    t.mock.timers.tick(wait)
    output.write(chunk(300))
  }
  t.mock.timers.tick(2000)
  output.flush()
  again(0)
  assert.deepEqual([leads(), runs[1].written], [1, chunk(300).length], 'not after a seek')
  t.mock.timers.tick(100)
  output.flush()
  again(1)
  assert.equal(leads(), 1, 'nor after another right away')
  t.mock.timers.tick(2000)
  output.setRate(96000)
  runs[2].emit('exit', 0)
  for (let i = 0; i < 3; i++) output.write(chunk(300))
  assert.equal(leads(), 2, 'another rate')
  t.mock.timers.tick(2000)
  output.stop()
  runs[3].emit('exit', 0)
  t.mock.timers.tick(5000)
  for (let i = 0; i < 3; i++) output.write(chunk(300))
  assert.equal(leads(), 3, 'after a while')
  for (const ms of [-1, 2001, NaN]) assert.throws(() => output.setLead(ms))
})

test('exclusive: lists the sound devices, and who uses the one chosen', async () => {
  const objects = [
    node(1, 'running', { 'node.name': 'dac', 'node.nick': 'DAC', 'media.class': 'Audio/Sink' }),
    node(2, 'idle', {
      'node.name': 'a',
      'node.nick': 'HDMI',
      'node.description': 'First',
      'media.class': 'Audio/Sink',
    }),
    node(3, 'idle', {
      'node.name': 'b',
      'node.nick': 'HDMI',
      'node.description': 'Second',
      'media.class': 'Audio/Sink',
    }),
    node(4, 'idle', { 'node.name': 'mic', 'media.class': 'Audio/Source' }),
    node(5, 'running', { 'application.name': 'mpv' }),
    link(5, 2),
  ]
  assert.deepEqual(exclusive.soundDevices(objects), [
    { name: 'dac', label: 'DAC' },
    { name: 'a', label: 'First' },
    { name: 'b', label: 'Second' },
  ])
  assert.deepEqual(exclusive.deviceUsers(objects, 'dac'), [])
  assert.equal(exclusive.deviceUsers(objects, 'a')[0].name, 'mpv')

  const { runs, run } = setup()
  const port = Object.assign(new EventEmitter(), { start() {}, told: [], postMessage: (data) => port.told.push(data) })
  const asked = []
  exclusive.connect(
    port,
    run,
    async (name) => (asked.push(name), []),
    async () => [{ name: 'a', label: 'First' }],
    null,
  )
  for (const data of [{ device: 'a' }, new Float32Array(44100), 'users', 'devices']) port.emit('message', { data })
  await new Promise((done) => setTimeout(done))
  assert.ok(runs[0].args.includes('--target=a'))
  assert.deepEqual(asked, ['a'])
  assert.deepEqual(port.told.at(-1), { type: 'devices', devices: [{ name: 'a', label: 'First' }], direct: false })
})

test("exclusive: waits for Deezer's own output to close, and only names other apps", async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const rest = () => new Promise((done) => setImmediate(done))
  const deezer = { name: 'Deezer', playing: false, recording: false }
  const firefox = { name: 'Firefox', playing: true, recording: false }
  async function share(answers) {
    const { runs, run } = setup()
    const port = Object.assign(new EventEmitter(), {
      start() {},
      told: [],
      postMessage: (data) => port.told.push(data),
    })
    let asked = 0
    exclusive.connect(port, run, async () => answers[Math.min(asked++, answers.length - 1)])
    const send = (data) => port.emit('message', { data })
    const sound = () => send(new Float32Array(44100))
    send(new Float32Array(4410))
    runs[0].fail('stream node 53 error: no target node available')
    for (let i = 1; i < 3; i++) {
      t.mock.timers.tick(80)
      runs[i].fail('stream node 53 error: no target node available')
    }
    sound()
    await rest()
    return { runs, port, send, sound, asked: () => asked }
  }

  const own = await share([[deezer], [deezer], []])
  assert.equal(own.runs[3].exclusive, false)
  for (let i = 0; i < 2; i++) {
    t.mock.timers.tick(1000)
    await rest()
  }
  assert.ok(own.runs[3].ended, 'free now')
  own.sound()
  own.runs[3].emit('exit', 0)
  own.sound()
  assert.equal(own.runs[4].exclusive, true)
  assert.deepEqual(own.port.told, [{ type: 'open', alone: true }])

  for (const answer of [[deezer, firefox], [{ ...deezer, recording: true }], null]) {
    const other = await share([answer])
    assert.deepEqual(other.port.told, [{ type: 'open', alone: false }])
    assert.equal(other.runs[3].ended, undefined)
  }

  // It does not look for ever, nor after a stop.
  const stuck = await share([[deezer]])
  for (let i = 0; i < 20; i++) {
    t.mock.timers.tick(1000)
    await rest()
  }
  assert.deepEqual([stuck.asked(), stuck.port.told], [13, [{ type: 'open', alone: false }]])
  const stopped = await share([[deezer]])
  stopped.send('stop')
  t.mock.timers.tick(5000)
  await rest()
  assert.equal(stopped.asked(), 1)
})

test('exclusive: tells when the device is free for the browser', () => {
  const { runs, output } = setup()
  let free = 0
  const wait = () => output.whenFree(() => free++)
  wait()
  assert.equal(free, 1, 'nothing plays')
  output.write(chunk(300))
  output.stop()
  wait()
  assert.equal(free, 1, 'the rest still plays')
  runs[0].emit('exit', 0)
  assert.equal(free, 2)
  // Turned on again in between: free once that has stopped as well.
  output.write(chunk(300))
  output.stop()
  wait()
  output.write(chunk(300))
  runs[1].emit('exit', 0)
  assert.equal(free, 2)
  output.flush()
  runs[2].emit('exit', null)
  assert.equal(free, 3)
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
