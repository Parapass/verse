// Exclusive lossless without PipeWire (setting `direct`): takes the sound device from it,
// and plays with ALSA's own player straight to the hardware. Nothing changes the volume
// on that way. exclusive.cjs uses it as it does PipeWire's player.
const fs = require('node:fs')
const { EventEmitter } = require('node:events')
const { spawn } = require('node:child_process')

const PLAYER = '/usr/bin/aplay'
/** Asks PipeWire to let go of a card, and keeps it until it is stopped. */
const RESERVE = '/usr/bin/pw-reserve'
/** Stops those when Deezer is gone, however it ended. The player at once: PipeWire does not
 *  find a device that is still in use when it gets the card back. */
const TIE = '/usr/bin/setpriv'
const tied = (signal, ...command) => ['--pdeathsig', signal, ...command]
/** Devices take one or more of these, best first. Each: bytes, and how it is written. */
const FORMATS = {
  S32_LE: [4, 31, (out, value, at) => out.writeInt32LE(value, at)],
  S24_3LE: [3, 23, (out, value, at) => out.writeIntLE(value, at, 3)],
  S24_LE: [4, 23, (out, value, at) => out.writeInt32LE(value, at)],
  S16_LE: [2, 15, (out, value, at) => out.writeInt16LE(value, at)],
}
/** The card is given back this long (ms) after the last sound. */
const KEEP = 1000
const PATIENCE = 2500
/** What the device itself holds (µs). The player has no say over when it runs, and on a
 *  busy computer that can be late. */
const BUFFER = 300000
const READY = 400

const available = () => [PLAYER, RESERVE, TIE].every((file) => fs.existsSync(file))

/** 32-bit numbers to what the device takes. */
function convert(chunk, format) {
  const [size, bits, put] = FORMATS[format]
  const count = chunk.length / 4
  const out = Buffer.allocUnsafe(count * size)
  const scale = 2 ** bits
  for (let i = 0; i < count; i++)
    put(out, Math.max(-scale, Math.min(scale - 1, Math.round(chunk.readFloatLE(i * 4) * scale))), i * size)
  return out
}

/** Where a sound device is, from what pw-dump prints: { name, label, card, pcm }, or null
 *  if it is no device of ALSA's, such as a Bluetooth one. Without a name, the default. */
function locate(objects, chosen = '') {
  const name =
    chosen ||
    objects.flatMap((object) => object?.metadata || []).find((entry) => entry.key === 'default.audio.sink')?.value?.name
  const props = objects.map((object) => object?.info?.props || {}).find((each) => name && each['node.name'] === name)
  const [card, device] = [props?.['api.alsa.pcm.card'], props?.['alsa.device']].map((each) => Number(each ?? NaN))
  if (!Number.isInteger(card) || !Number.isInteger(device)) return null
  return { name, label: String(props['node.nick'] || props['node.description'] || name).slice(0, 80), card, device }
}

/** The format to use, from what aplay says of the device, or '' if it can't play `rate`. */
function formatFor(text, rate) {
  const line = (name) => text.match(new RegExp(`^${name}: +(.+)$`, 'm'))?.[1] || ''
  const fits = (name, value) => {
    const [low, high = low] = (line(name).match(/\d+/g) || []).map(Number)
    return value >= low && value <= high
  }
  const formats = line('FORMAT').split(/\s+/)
  return (
    (fits('RATE', rate) && fits('CHANNELS', 2) && Object.keys(FORMATS).find((each) => formats.includes(each))) || ''
  )
}

/** What a playing device says of itself: `run` changes when it ran dry and started anew,
 *  `frames` were heard since and `queued` are in it. Null while it does not play. */
function readStatus(text) {
  const value = (name) => text.match(new RegExp(`^${name}\\s*: *(\\S+)`, 'm'))?.[1]
  if (value('state') !== 'RUNNING') return null
  const frames = Number(value('hw_ptr'))
  return { run: value('trigger_time'), frames, queued: Number(value('appl_ptr')) - frames }
}
function statusOf(card, device) {
  try {
    return readStatus(fs.readFileSync(`/proc/asound/card${card}/pcm${device}p/sub0/status`, 'utf8'))
  } catch {
    return null
  }
}

/** `dump` resolves to what pw-dump prints, parsed. */
function createAlsa(dump, run = spawn, wait = PATIENCE, status = statusOf) {
  /** { asked, name, label, card, device, process, formats }, the last by rate */
  let held = null
  let idle
  let playing = 0
  /** One after the other. */
  let queue = Promise.resolve()
  const inTurn = (job) => (queue = queue.then(job, job))

  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  /** Get a card from PipeWire. Resolves to the process that keeps it. */
  async function reserve(card) {
    const process = run(TIE, tied('TERM', RESERVE, '-n', 'Audio' + card, '-a', 'Verse', '-p', '10', '-r'), {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    await new Promise((resolve, reject) => {
      let text = ''
      const late = setTimeout(() => reject(Error('Not let go of')), wait)
      process.stdout.on('data', (data) => {
        text += data
        if (!/reserve acquired/.test(text)) return
        clearTimeout(late)
        resolve()
      })
      process.once('error', reject)
      process.once('exit', () => reject(Error('Refused')))
    }).catch((error) => {
      process.kill('SIGTERM')
      throw error
    })
    return process
  }
  const letGo = (process) =>
    new Promise((resolve) => {
      process.once('exit', resolve)
      if (process.kill('SIGTERM') === false) resolve()
      setTimeout(resolve, wait)
    })

  /** Whether PipeWire has the device again, and as the default if it was. Until then,
   *  nothing else can play there. */
  async function isBack({ name, asked }) {
    for (const end = Date.now() + wait / 2; ; await pause(100)) {
      const objects = (await dump()) || []
      if (locate(objects, name) && (asked || locate(objects)?.name === name)) return true
      if (Date.now() > end) return !!locate(objects, name)
    }
  }

  async function giveBack() {
    if (!held) return
    const mine = held
    held = null
    await letGo(mine.process)
    // PipeWire can miss a device that was not ready when it looked. Then it has to again.
    for (let tries = 0; tries < 3 && !(await isBack(mine)); tries++) {
      const process = await reserve(mine.card).catch(() => null)
      await pause(READY)
      if (process) await letGo(process)
    }
  }

  async function take(asked) {
    if (held?.asked === asked) return held
    await giveBack()
    const place = locate((await dump()) || [], asked)
    if (!place) throw Error('Not a device of ALSA')
    const process = await reserve(place.card)
    const mine = { ...place, asked, process, formats: new Map() }
    process.once('exit', () => held === mine && (held = null))
    return (held = mine)
  }

  /** What the device can do, and what comes of this rate and format. Plays nothing. */
  const look = (hardware, rate, format = 'S16_LE') =>
    new Promise((resolve, reject) => {
      const process = run(
        PLAYER,
        ['-D', hardware, '--dump-hw-params', '-t', 'raw', '-f', format, '-r', String(rate), '-c', '2', '/dev/null'],
        { stdio: ['ignore', 'ignore', 'pipe'] },
      )
      let text = ''
      process.stderr.on('data', (data) => (text += data))
      process.once('error', reject)
      process.once('close', () => resolve(text))
    })

  /** PipeWire still closes the device after it let go of the card, a USB one for a while. */
  async function lookWhenReady(hardware, rate) {
    for (const end = Date.now() + wait; ; await pause(50)) {
      const text = await look(hardware, rate)
      if (/^FORMAT:/m.test(text) || Date.now() > end) return text
    }
  }

  /** The format for a rate, or ''. Asked once: that opens the device, which can take long. */
  async function findFormat({ card, device, formats }, rate) {
    if (formats.has(rate)) return formats.get(rate)
    const hardware = `hw:${card},${device}`
    let format = formatFor(await lookWhenReady(hardware, rate), rate)
    // A range of rates can have gaps.
    if (format && /rate is not accurate/i.test(await look(hardware, rate, format))) format = ''
    if (format) formats.set(rate, format)
    return format
  }

  return {
    /** Play what is written at `rate`. Stands in for a process, and says `begin` once the
     *  device is there. */
    play(rate, asked) {
      const it = Object.assign(new EventEmitter(), { stderr: new EventEmitter() })
      let player = null
      let early = []
      let size = 0
      let ending = false
      let over = false
      let format = ''
      playing++
      clearTimeout(idle)
      const gone = (code) => {
        if (!--playing) idle = setTimeout(() => !playing && inTurn(() => (playing ? null : giveBack())), KEEP)
        it.emit('exit', code)
      }
      const end = (code) => {
        if (over) return
        over = true
        gone(code)
      }
      inTurn(async () => {
        if (over) return
        const mine = await take(asked)
        if (over) return
        format = await findFormat(mine, rate)
        if (!format) throw Error('Not at this rate')
        if (over) return
        it.status = () => status(mine.card, mine.device)
        player = run(
          TIE,
          tied(
            'KILL',
            PLAYER,
            '-q',
            '-D',
            `hw:${mine.card},${mine.device}`,
            '-t',
            'raw',
            '-f',
            format,
            '-r',
            String(rate),
            '-c',
            '2',
            '--buffer-time=' + BUFFER,
            '-',
          ),
          { stdio: ['pipe', 'ignore', 'pipe'] },
        )
        player.stdin.on('error', () => {})
        player.stderr.on('data', (data) => it.stderr.emit('data', data))
        player.once('error', () => end(1))
        player.once('exit', end)
        for (const chunk of early) player.stdin.write(convert(chunk, format))
        it.emit('begin')
        early = []
        if (ending) player.stdin.end()
      }).catch((error) => {
        it.stderr.emit('data', error.message)
        end(1)
      })
      it.stdin = {
        on() {},
        get writableLength() {
          return player ? (player.stdin.writableLength / FORMATS[format][0]) * 4 : size
        },
        write(chunk) {
          if (over || ending) return
          if (player) return void player.stdin.write(convert(chunk, format))
          early.push(chunk)
          size += chunk.length
        },
        end() {
          ending = true
          player?.stdin.end()
        },
      }
      it.kill = (signal) => {
        if (player) player.kill(signal)
        else if (!over) {
          // At once, or a player could still start and be forgotten.
          over = true
          setImmediate(gone, 1)
        }
      }
      return it
    },
    /** Give the card back. Resolves once PipeWire has it. */
    release() {
      clearTimeout(idle)
      return inTurn(() => (playing ? null : giveBack()))
    },
    /** The device that PipeWire can't see meanwhile: { name, label }, or null. */
    holds: () => held && { name: held.name, label: held.label },
  }
}

module.exports = { available, convert, createAlsa, formatFor, locate, readStatus }
