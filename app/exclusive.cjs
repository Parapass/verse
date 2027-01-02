// Exclusive lossless (tweak `exclusive`, Linux with PipeWire). Deezer's browser
// converts all sound to 48 kHz. The page sends its samples here before that, over
// a port (exclusive-preload.cjs), and PipeWire's own player takes them at the song's
// rate. It asks for the sound device alone; while another app uses it, it is shared.
const fs = require('node:fs')
const path = require('node:path')
const { execFile, spawn } = require('node:child_process')
const alsa = require('./alsa.cjs')

const PLAYER = '/usr/bin/pw-cat'
const DUMP = '/usr/bin/pw-dump'
const RATES = [44100, 48000, 88200, 96000, 176400, 192000]
const FRAME = 8 // two 32-bit samples
const bytes = (ms, rate) => Math.round((rate * ms) / 1000) * FRAME
/** Collected before the first is played, so that a late one makes no gap. */
const HOLD = 250
/** Without PipeWire, which makes its player run on time. src/exclusive.js knows both. */
const HOLD_DIRECT = 400
/** More than this (ms) beyond that, and a seek would be heard too late. */
const SPARE = 300
/** More waiting than this, and the page runs ahead of the sound device. The first
 *  part is in the pipe, which does not say how full it is. */
const AHEAD = 400
const PIPE = 65536
/** A player that runs this long (ms) has the device; before, it may be refused. */
const SETTLED = 1500
const MAX_CHUNK = bytes(1000, 192000)

/** A device that was idle for longer may have gone to sleep. */
const AWAKE = 3000
const MOST_LEAD = 2000

const TRIES = 3
/** In place of a player, between two tries. */
const WAITING = {}

const args = (alone, rate, device) => [
  '--playback',
  '--raw',
  '--rate=' + rate,
  '--channels=2',
  '--format=f32',
  '--latency=40ms',
  '--media-role=Music',
  // Without one, PipeWire's default.
  ...(device ? ['--target=' + device] : []),
  '-P',
  `{ node.name=Verse media.name=Deezer node.force-rate=${rate} state.restore-props=false${alone ? ' node.exclusive=true' : ''} }`,
  '-',
]

/** Also of one that is not connected. */
const isDevice = (name) => typeof name === 'string' && name.length <= 200 && !/[\x00-\x1f]/.test(name)

const silent = (chunk) => chunk.every((byte) => byte === 0)

/** Plays what it is given. `tell` hears { type: 'open', alone }, { type: 'failed' } and
 *  { type: 'lead', ms }: that much silence goes first, and the song has to wait as long.
 *  `card` is the way around PipeWire (alsa.cjs), used while `direct`. */
function createOutput(tell, run = spawn, now = Date.now, card = null) {
  let direct = false
  let child = null
  /** Told to stop, and still using the device. */
  let leaving = null
  let rate = RATES[0]
  /** The name of the sound device chosen, or none. */
  let device = ''
  /** Silence (ms) for a device that misses the start while it changes its rate. */
  let lead = 0
  /** What the device last played: { rate, device, at }. */
  let awake = null
  let held = []
  let size = 0
  /** What a player got before it settled, for the next one if it is refused. */
  let given = []
  let failures = 0
  let busy = 0
  let asked = false
  /** To be told once no player uses the device. */
  let waiters = []
  const inUse = () => !!leaving || (!!child && child !== WAITING)

  function open(alone) {
    if (leaving) {
      child = WAITING
      return
    }
    if (!direct && card?.holds()) {
      child = WAITING
      card.release().then(() => child === WAITING && !leaving && open(alone))
      return
    }
    const process = direct
      ? card.play(rate, device)
      : run(PLAYER, args(alone, rate, device), { stdio: ['pipe', 'ignore', 'pipe'] })
    child = process
    let trouble = ''
    let over = false
    process.stderr.on('data', (data) => (trouble = (trouble + data).slice(-2000)))
    process.stdin.on('error', () => {})
    const end = () => {
      if (over) return
      over = true
      ended(process)
      if (!inUse()) for (const run of waiters.splice(0)) run()
    }
    function ended(process) {
      if (process.fed && now() - process.fed >= lead && (leaving === process || settled(process)))
        awake = { rate: process.rate, device: process.device, at: now() }
      if (leaving === process) {
        leaving = null
        if (child === WAITING) open(true)
      }
      if (child !== process) return
      child = null
      const late = !held
      if (settled(process)) busy = failures = 0
      else if (late) held = given
      held ??= []
      size = held.reduce((sum, chunk) => sum + chunk.length, 0)
      given = []
      if (alone && /no target node/.test(trouble)) {
        // In use, but maybe only by what was just closed. Then share it.
        if (late || ++busy >= TRIES) return open(false)
        child = WAITING
        setTimeout(() => child === WAITING && open(true), 80)
        return
      }
      if (++failures < 3) return open(true)
      close()
      tell({ type: 'failed' })
    }
    process.on('error', end)
    process.on('exit', end)
    process.alone = alone
    process.direct = direct
    process.opened = now()
    Object.assign(process, { rate, device })
    // Taking the card took a while, and the page went on: it waits that long now.
    process.on('begin', () => {
      const late = process.fed ? now() - process.fed : 0
      if (child === process && late > 50) tell({ type: 'lead', ms: Math.max(process.lead, late) })
    })
  }

  /** The silence that the device needs now. */
  const leadNow = () => (awake?.rate === rate && awake.device === device && now() - awake.at < AWAKE ? 0 : lead)

  /** How much (ms) a device without PipeWire still has to play, or null if it can't be told. */
  function waitingIn(process) {
    const status = process.direct && process.fed ? process.status?.() : null
    if (!status) return null
    // Once it ran dry, all there is since is in the device.
    if (process.run !== status.run) {
      process.before = process.run === undefined ? 0 : process.sent - status.frames - status.queued
      process.run = status.run
    }
    return ((process.sent - process.before - status.frames) / process.rate) * 1000
  }
  function feed(process, chunk) {
    process.sent = (process.sent || 0) + chunk.length / FRAME
    process.stdin.write(chunk)
  }
  /** Where nobody hears it: silence, until as much is waiting as there should be. */
  const refill = (process, waiting) =>
    waiting < HOLD_DIRECT - 10 && feed(process, Buffer.alloc(bytes(HOLD_DIRECT - waiting, process.rate)))

  const settled = (process) => now() - process.opened > SETTLED

  function close() {
    const process = child === WAITING ? null : child
    if (process) leaving = process
    if (process?.alone && settled(process)) busy = 0
    child = null
    held = []
    given = []
    size = 0
    return process
  }

  /** Play the rest and let go of the device. */
  const stop = () => close()?.stdin.end()

  return {
    /** The rate of what comes next. */
    setRate(next) {
      if (!RATES.includes(next)) throw Error('Unknown rate')
      if (next === rate) return
      // After a skip, the rest of the song before is not wanted.
      if (child?.skipped && now() - child.skipped < SETTLED) close().kill('SIGKILL')
      else stop()
      rate = next
    },
    setLead(ms) {
      if (!(ms >= 0 && ms <= MOST_LEAD)) throw Error('Not a time')
      lead = Math.round(ms)
    },
    /** The device for what comes next, by its name in PipeWire. */
    setDevice(next) {
      if (!isDevice(next)) throw Error('Not a device')
      if (next === device) return
      stop()
      device = next
      busy = 0
      asked = false
    },
    /** Around PipeWire or not, for what comes next. */
    setDirect(next) {
      next = !!next && !!card
      if (next === direct) return
      stop()
      direct = next
      awake = null
      busy = 0
      asked = false
    },
    write(chunk) {
      if (!child) {
        failures = 0
        open(true)
      }
      if (held) {
        held.push(chunk)
        size += chunk.length
        if (size < bytes(direct ? HOLD_DIRECT : HOLD, rate) || child === WAITING) return
        // Do not try for long again while the other app is there.
        if (!child.alone) busy = TRIES - 1
        tell({ type: 'open', alone: child.alone })
        const ms = leadNow()
        if (ms) tell({ type: 'lead', ms })
        feed(child, Buffer.concat([Buffer.alloc(bytes(ms, rate)), ...held]))
        child.fed = now()
        child.lead = ms
        given = held
        held = null
        return
      }
      if (!settled(child)) given.push(chunk)
      else if (given.length) {
        given = []
        failures = 0
        if (child.alone) asked = false
      }
      if (child.direct) {
        const waiting = waitingIn(child)
        if (waiting > HOLD_DIRECT + SPARE) tell({ type: 'ahead' })
        feed(child, chunk)
        if (waiting !== null && silent(chunk)) refill(child, waiting + chunk.length / bytes(1, rate))
        return
      }
      const waiting = child.stdin.writableLength
      if (waiting + PIPE > bytes(AHEAD, rate)) tell({ type: 'ahead' })
      child.stdin.write(chunk)
      // The device is a little faster than the page: make up for it in silence.
      if (!waiting && silent(chunk)) child.stdin.write(chunk)
    },
    /** Drop what has not been heard yet, as after a seek. */
    flush() {
      // Opening a device again can take a second. What it has is over sooner.
      const waiting = child && child !== WAITING && !held ? waitingIn(child) : null
      if (waiting !== null && waiting <= HOLD_DIRECT + SPARE) {
        given = []
        child.skipped = now()
        refill(child, waiting)
        return
      }
      close()?.kill('SIGKILL')
    },
    stop,
    /** Run `done` when the device is let go of, or now if it is. */
    whenFree(done) {
      const free = () => (card?.holds() ? card.release().then(done) : done())
      if (inUse()) waiters.push(free)
      else free()
    },
    /** Try to get a shared device alone. */
    retry() {
      if (!held && child && !child.alone) stop()
    },
    /** After a song, see once whether a shared device is free by now. */
    ended() {
      if (held || child.alone || asked) return
      asked = true
      stop()
    },
  }
}

/** Who else uses the sound device Verse plays on, from what pw-dump prints:
 *  { name, playing, recording } each, or null if that cannot be told. Whatever is
 *  linked to the device keeps it from being used alone, also while it is paused or
 *  only records what the device plays. */
function deviceUsers(objects, chosen = '') {
  const info = (object) => object.info || {}
  const props = (object) => info(object).props || {}
  const ofType = (type) => objects.filter((object) => object?.type === 'PipeWire:Interface:' + type)
  const nodes = new Map(ofType('Node').map((node) => [node.id, node]))
  const clients = new Map(ofType('Client').map((client) => [client.id, client]))
  const links = ofType('Link').map((link) => [info(link)['output-node-id'], info(link)['input-node-id']])
  const isOwn = (id) => props(nodes.get(id) || {})['node.name'] === 'Verse'

  const standard =
    chosen ||
    ofType('Metadata')
      .flatMap((object) => object.metadata || [])
      .find((entry) => entry.key === 'default.audio.sink')?.value?.name
  const device =
    links.find(([from]) => isOwn(from))?.[1] ??
    [...nodes.values()].find((node) => standard && props(node)['node.name'] === standard)?.id
  if (device === undefined) return null

  const users = new Map()
  for (const [from, to] of links) {
    if (from !== device && to !== device) continue
    const node = nodes.get(from === device ? to : from)
    if (!node || isOwn(node.id)) continue
    const about = { ...props(clients.get(props(node)['client.id']) || {}), ...props(node) }
    const binary = String(about['application.process.binary'] || '')
    let name = String(
      about['application.name'] || about['node.description'] || about['node.name'] || binary || 'Unknown',
    )
    // Many apps only say "Chromium" or "WEBRTC VoiceEngine".
    if (binary && binary !== 'electron' && !name.toLowerCase().includes(binary.toLowerCase())) name += ` (${binary})`
    const recording = from === device
    const user = users.get(name + recording) || { name: name.slice(0, 80), playing: false, recording }
    user.playing ||= info(node).state === 'running'
    users.set(name + recording, user)
  }
  return [...users.values()]
}

/** The sound devices there are, from what pw-dump prints: { name, label } each. */
function soundDevices(objects) {
  const found = objects
    .filter((object) => object?.type === 'PipeWire:Interface:Node')
    .map((object) => object.info?.props || {})
    .filter((props) => /^Audio\/(Sink|Duplex)$/.test(props['media.class']) && props['node.name'])
    .map((props) => ({
      name: String(props['node.name']),
      short: String(props['node.nick'] || props['node.description'] || props['node.name']).slice(0, 80),
      long: String(props['node.description'] || props['node.name']).slice(0, 80),
    }))
  // The short name, unless two have the same.
  const isAlone = ({ short }) => found.filter((other) => other.short === short).length === 1
  return found.map((device) => ({ name: device.name, label: isAlone(device) ? device.short : device.long }))
}

/** Asks PipeWire, and gives what it prints to `read`. Resolves to null when it does not
 *  answer. */
const ask = (run, read) =>
  new Promise((resolve) => {
    run(DUMP, ['--no-colors'], { timeout: 3000, maxBuffer: 64 * 1024 * 1024 }, (error, text) => {
      try {
        resolve(error ? null : read(JSON.parse(text)))
      } catch {
        resolve(null)
      }
    })
  })

const direct = alsa.available() ? alsa.createAlsa(() => ask(execFile, (objects) => objects)) : null
const findUsers = (run = execFile, device = '') => ask(run, (objects) => deviceUsers(objects, device))
const findDevices = (run = execFile) => ask(run, soundDevices)

/** The samples in a message of the page, or null. */
function samples(data) {
  if (!(data instanceof Float32Array) || !data.length || data.byteLength > MAX_CHUNK || data.length % 2) return null
  return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
}

/** Deezer's browser keeps its own output open for some seconds after its last sound. */
const LINGER = 1000
const LOOKS = 12

function connect(port, run, users = (device) => findUsers(execFile, device), devices = findDevices, card = direct) {
  let device = ''
  let looks = 0
  let timer
  const settle = () => {
    clearTimeout(timer)
    timer = null
    looks = 0
  }
  /** Shared: if only Deezer itself is in the way, wait until it is not. */
  async function look(message) {
    const mine = (timer = setTimeout(() => {}, 0))
    const found = await users(device).catch(() => null)
    if (timer !== mine) return
    timer = null
    const own = found?.every(({ name, recording }) => name === 'Deezer' && !recording)
    if (!own || ++looks > LOOKS) return port.postMessage(message)
    if (found.length) timer = setTimeout(() => look(message), LINGER)
    else output.retry()
  }
  const output = createOutput(
    (message) => {
      if (message.type === 'open') {
        if (!message.alone) {
          clearTimeout(timer)
          look(message).catch(() => {})
          return
        }
        settle()
      }
      port.postMessage(message)
    },
    run,
    Date.now,
    card,
  )
  port.on('message', ({ data }) => {
    // Deezer quits on any error that is not caught.
    try {
      const chunk = samples(data)
      if (chunk) output.write(chunk)
      else if (data?.rate) output.setRate(data.rate)
      else if (typeof data?.direct === 'boolean') {
        settle()
        output.setDirect(data.direct)
      } else if (typeof data?.lead === 'number') output.setLead(data.lead)
      else if (typeof data?.device === 'string') {
        settle()
        output.setDevice(data.device)
        device = data.device
      } else if (data === 'flush') output.flush()
      else if (data === 'ended') output.ended()
      else if (data === 'stop') {
        settle()
        output.stop()
      } else if (data === 'release') {
        settle()
        output.stop()
        output.whenFree(() => port.postMessage({ type: 'free' }))
      } else if (data === 'users') {
        users(device)
          .catch(() => null)
          .then((found) => port.postMessage({ type: 'users', users: found }))
          .catch(() => {})
      } else if (data === 'devices') {
        devices()
          .catch(() => null)
          .then((found) => {
            const held = card?.holds()
            if (held && found && !found.some(({ name }) => name === held.name)) found = [...found, held]
            port.postMessage({ type: 'devices', devices: found, direct: !!card })
          })
          .catch(() => {})
      }
    } catch {
      output.flush()
      port.postMessage({ type: 'failed' })
    }
  })
  port.on('close', () => {
    settle()
    output.flush()
  })
  port.start()
}

const available = () => process.platform === 'linux' && fs.existsSync(PLAYER)

/** Let Deezer's pages in `session` use it. */
function attach(session) {
  if (!available() || attached.has(session)) return
  attached.add(session)
  session.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'exclusive-preload.cjs') })
  // The page may read the sound of podcasts from other sites, or it would be silent.
  session.webRequest.onHeadersReceived({ urls: ['*://*/*'], types: ['media'] }, (details, callback) => {
    const headers = details.responseHeaders || {}
    const allowed = Object.keys(headers).some((name) => name.toLowerCase() === 'access-control-allow-origin')
    callback(allowed ? {} : { responseHeaders: { ...headers, 'Access-Control-Allow-Origin': ['*'] } })
  })
}
const attached = new WeakSet()

function listen(ipcMain) {
  ipcMain.on('verse-exclusive', ({ ports: [port], senderFrame }) => {
    if (!port) return
    if (senderFrame?.origin === 'https://www.deezer.com' && !senderFrame.parent) connect(port)
    else port.close()
  })
}

module.exports = { attach, available, connect, createOutput, deviceUsers, findUsers, listen, samples, soundDevices }
