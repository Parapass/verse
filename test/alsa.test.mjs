import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import alsa from '../app/alsa.cjs'
import exclusive from '../app/exclusive.cjs'

const sink = (name, card, device) => ({
  info: {
    props: { 'node.name': name, 'node.nick': name.toUpperCase(), 'api.alsa.pcm.card': card, 'alsa.device': device },
  },
})
const standard = { metadata: [{ key: 'default.audio.sink', value: { name: 'dac' } }] }
const floats = (...values) => Buffer.from(Float32Array.from(values).buffer)

test('alsa: every sample is written exactly', () => {
  const values = [0, 1, -1, 2 ** 23 - 1, -(2 ** 23), 1234567]
  const given = floats(...values.map((value) => value / 2 ** 23))
  const s32 = alsa.convert(given, 'S32_LE')
  assert.deepEqual(
    values.map((_, i) => s32.readInt32LE(i * 4) / 256),
    values,
  )
  const s24 = alsa.convert(given, 'S24_3LE')
  assert.deepEqual(
    values.map((_, i) => s24.readIntLE(i * 3, 3)),
    values,
  )
  const s16 = alsa.convert(floats(-1, 32767 / 32768, 1 / 32768), 'S16_LE')
  assert.deepEqual(
    [0, 2, 4].map((at) => s16.readInt16LE(at)),
    [-32768, 32767, 1],
  )
  assert.deepEqual(alsa.convert(floats(1, -1.5), 'S32_LE').readInt32LE(0), 2 ** 31 - 1, 'too loud is cut')
})

test('alsa: finds the hardware, and what it takes', () => {
  const objects = [sink('dac', 0, 0), sink('hdmi', '1', '3'), { info: { props: { 'node.name': 'headset' } } }, standard]
  assert.deepEqual(alsa.locate(objects, 'hdmi'), { name: 'hdmi', label: 'HDMI', card: 1, device: 3 })
  assert.equal(alsa.locate(objects).name, 'dac')
  assert.equal(alsa.locate(objects, 'headset'), null)
  assert.equal(alsa.locate([], 'dac'), null)
  const says = (format, rate) => `HW Params:\nFORMAT:  ${format}\nCHANNELS: 2\nRATE: ${rate}\n`
  assert.equal(alsa.formatFor(says('S16_LE S32_LE', '[44100 192000]'), 96000), 'S32_LE')
  assert.equal(alsa.formatFor(says('S16_LE S24_3LE', '48000'), 48000), 'S24_3LE')
  assert.equal(alsa.formatFor(says('S16_LE', '[32000 48000]'), 96000), '')
  assert.equal(alsa.formatFor('aplay: audio open error', 48000), '')
})

/** Stands in for pw-reserve and aplay. */
function setup({ gaps = [], slow = 0, closing = 0, missed = 0 } = {}) {
  const runs = []
  let there = true
  const run = (_file, args) => {
    const kind = args.includes('--dump-hw-params') ? 'look' : args.includes('/usr/bin/aplay') ? 'play' : 'reserve'
    const child = Object.assign(new EventEmitter(), {
      kind,
      args,
      wrote: [],
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: () =>
        void setImmediate(() => {
          child.stopped = true
          if (kind === 'reserve') there = missed-- <= 0
          child.emit('exit', 1)
        }),
    })
    child.stdin = Object.assign(new EventEmitter(), {
      writableLength: 0,
      write: (data) => child.wrote.push(data),
      end: () => setImmediate(() => child.emit('exit', 0)),
    })
    runs.push(child)
    setImmediate(() => {
      if (kind === 'reserve') setTimeout(() => child.stdout.emit('data', 'reserve acquired\n'), slow)
      if (kind !== 'look') return
      if (closing-- > 0) {
        child.stderr.emit('data', 'audio open error: Device or resource busy\n')
        return child.emit('close', 1)
      }
      const rate = args[args.indexOf('-r') + 1]
      if (gaps.includes(+rate)) child.stderr.emit('data', 'Warning: rate is not accurate\n')
      child.stderr.emit('data', 'FORMAT: S16_LE S32_LE\nCHANNELS: 2\nRATE: [44100 192000]\n')
      child.emit('close', 0)
    })
    return child
  }
  const card = alsa.createAlsa(
    async () => [...(there ? [sink('dac', 0, 0)] : []), sink('hdmi', 1, 3), standard],
    run,
    2000,
  )
  const told = []
  const pipewire = []
  const output = exclusive.createOutput(
    (message) => told.push(message),
    (_file, args) => {
      pipewire.push({ args, held: card.holds() })
      return Object.assign(new EventEmitter(), {
        stderr: new EventEmitter(),
        stdin: Object.assign(new EventEmitter(), { write() {}, end() {}, writableLength: 0 }),
      })
    },
    Date.now,
    card,
  )
  output.setDirect(true)
  const kinds = () => runs.map((each) => each.kind).filter((kind) => kind !== 'look')
  return { runs, kinds, card, told, output, pipewire }
}
const rest = (ms = 250) => new Promise((done) => setTimeout(done, ms))
/** Slow computers take longer for the same. */
async function until(condition) {
  for (let i = 0; i < 200 && !condition(); i++) await rest(20)
}
const sound = (ms, rate = 44100) => floats(...Array(Math.round((rate * ms) / 1000) * 2).fill(0.5))

test('alsa: takes the card once, plays at each rate, and loses nothing', async () => {
  const { runs, kinds, output, card, told } = setup()
  output.write(sound(300))
  output.write(sound(100))
  await until(() => kinds().length >= 2)
  assert.deepEqual(kinds(), ['reserve', 'play'])
  assert.ok(runs[0].args.join(' ').includes('-n Audio0'))
  const first = runs.find((each) => each.kind === 'play')
  assert.ok(first.args.join(' ').includes('-D hw:0,0 -t raw -f S32_LE -r 44100'))
  assert.equal(Buffer.concat(first.wrote).length, sound(400).length)
  assert.deepEqual(
    told.filter(({ type }) => type === 'open' || type === 'failed'),
    [{ type: 'open', alone: true }],
  )
  assert.deepEqual(card.holds(), { name: 'dac', label: 'DAC' })
  output.setRate(96000)
  output.write(sound(300, 96000))
  await until(() => kinds().length >= 3)
  assert.deepEqual(kinds(), ['reserve', 'play', 'play'], 'still the same card')
  assert.ok(runs.at(-1).args.join(' ').includes('-r 96000'))
})

test('alsa: the song waits for a device that takes long to get', async () => {
  const { output, told } = setup({ slow: 120 })
  output.setLead(0)
  output.write(sound(300))
  await until(() => told.some(({ type }) => type === 'lead'))
  const waits = told.filter(({ type }) => type === 'lead')
  assert.equal(waits.length, 1)
  assert.ok(waits[0].ms >= 100 && waits[0].ms < 2000)
})

test('alsa: another device, and back to PipeWire, give the card back first', async () => {
  const { kinds, output, card, pipewire } = setup()
  output.write(sound(300))
  await rest()
  output.setDevice('hdmi')
  output.write(sound(300))
  await until(() => kinds().length >= 4)
  assert.deepEqual(kinds(), ['reserve', 'play', 'reserve', 'play'])
  assert.equal(card.holds().name, 'hdmi')
  output.setDirect(false)
  output.write(sound(300))
  await rest()
  assert.deepEqual([pipewire.length, pipewire[0].held, card.holds()], [1, null, null])
})

test('alsa: waits for a device that is still being closed', async () => {
  const { kinds, output, told } = setup({ closing: 2 })
  output.write(sound(300))
  await until(() => kinds().length >= 2)
  assert.deepEqual(kinds(), ['reserve', 'play'])
  assert.ok(!told.some(({ type }) => type === 'failed'))
})

test('alsa: has PipeWire look again when it missed the device', async () => {
  const { kinds, output, card } = setup({ missed: 1 })
  output.write(sound(300))
  await rest()
  output.stop()
  await new Promise((done) => output.whenFree(done))
  assert.deepEqual([kinds(), card.holds()], [['reserve', 'play', 'reserve'], null])
})

test('alsa: no player is left behind by a seek, whenever it comes', async () => {
  for (let steps = 0; steps < 40; steps++) {
    const { runs, output } = setup()
    output.write(sound(300))
    for (let i = 0; i < steps; i++) await (i % 4 ? null : new Promise((done) => setImmediate(done)))
    output.flush()
    await new Promise((done) => output.whenFree(done))
    for (const player of runs.filter(({ kind }) => kind === 'play')) assert.ok(player.stopped, 'after ' + steps)
  }
})

test('alsa: lets go of the card when it stops, and when asked', async () => {
  const { output, card } = setup()
  output.write(sound(300))
  await rest()
  output.stop()
  await new Promise((done) => output.whenFree(done))
  assert.equal(card.holds(), null)
})

test('alsa: a rate that the device only nearly has is refused', async () => {
  const { kinds, output, told } = setup({ gaps: [88200] })
  output.setRate(88200)
  for (let i = 0; i < 4; i++) {
    output.write(sound(300, 88200))
    await rest()
  }
  assert.ok(!kinds().includes('play'))
  assert.ok(told.some(({ type }) => type === 'failed'))
  output.flush()
})
