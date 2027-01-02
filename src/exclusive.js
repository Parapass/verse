// Exclusive lossless (tweak `exclusive`): Deezer's sound goes to app/exclusive.cjs
// at the song's own sample rate, before the browser converts it. Once an element's
// sound is taken from it, it cannot be given back, so when this is off it goes to
// the browser's normal output from here.
import { range, toggle } from '../shared/settings.js'
import { h } from '../shared/util.js'
import { audioElement, withAudioElement } from './audio-element.js'
import { emit, on } from './core/app.js'
import { config, saveConfig } from './core/config.js'
import { enabled, mountModule } from './core/modules.js'
import { say } from './core/notice.js'
import { BELOW, settingControl, settingRow } from './settings.js'

/** From the element to the ear: what exclusive.cjs holds, with PipeWire and without. */
const DELAY = 0.25
const DELAY_DIRECT = 0.4
/** The device is let go after this long a pause. */
const PAUSE = 5000

// Reads the sound of a song and passes it on in blocks of 20 ms. While there is
// none, as in a pause, it sends silence, so that the device is not kept waiting.
const WORKER = `
let out, reader, hold = false, rate = 0, block, size = 0, last = 0
// The browser makes a 16-bit sample a number by dividing it by 32768, but by 32767 when it
// is above zero. Those come out a little too loud, and no longer whole steps for the
// device. Undone here when all of a piece fits that, which no other kind of sound does.
const STEP = Math.fround(1 / 32767)
const from16 = (plane) => plane.every((x) => x > 0 ? Math.fround(Math.round(x * 32767) * STEP) === x : Number.isInteger(x * 32768))
const restore = (planes) => {
  if (!planes.every(from16)) return
  for (const plane of planes) for (let i = 0; i < plane.length; i++) if (plane[i] > 0) plane[i] = Math.round(plane[i] * 32767) / 32768
}
const post = () => { if (size) out.postMessage(block.subarray(0, size)); size = 0 }
async function read(stream) {
  const mine = (reader = stream.getReader())
  let planes = []
  for (;;) {
    const { value, done } = await mine.read()
    if (done || mine !== reader) { value?.close(); return }
    const { sampleRate, numberOfFrames: frames, numberOfChannels: channels } = value
    if (sampleRate !== rate) {
      post()
      rate = sampleRate
      block = new Float32Array(Math.round(rate / 50) * 2)
      out.postMessage({ rate })
    }
    if (planes[0]?.length !== frames) planes = [new Float32Array(frames), new Float32Array(frames)]
    for (const i of [0, 1]) value.copyTo(planes[i], { planeIndex: Math.min(i, channels - 1), format: 'f32-planar' })
    value.close()
    restore(planes)
    for (let i = 0; i < frames; i++) {
      block[size++] = planes[0][i]
      block[size++] = planes[1][i]
      if (size === block.length) post()
    }
    last = performance.now()
  }
}
function stop() {
  reader?.cancel().catch(() => {})
  reader = null
  last = 0
}
setInterval(() => {
  const now = performance.now()
  if (hold || !last || now - last < 100) return
  post()
  out.postMessage(new Float32Array(Math.min(Math.round(((now - last) / 1000) * rate), rate / 2) * 2))
  last = now
}, 20)
onmessage = ({ data }) => {
  if (data.out) {
    out = data.out
    out.onmessage = ({ data }) => postMessage(data)
  } else if ('hold' in Object(data)) {
    hold = data.hold
    if (last) last = performance.now()
  } else if (data.stream) {
    const before = last
    stop()
    last = before
    read(data.stream)
  } else if (data === 'stop') {
    stop()
    post()
    out.postMessage('stop')
  } else {
    if (data === 'flush') size = 0
    out.postMessage(data)
  }
}`

let worker = null
/** Once the sound is taken: { element, context, source, stream, ended, leave, failed }. */
let audio = null
let sending = false
let told = false
let pausing

/** How far the sound is behind the player, in seconds. */
export const outputDelay = () => (sending ? (direct ? DELAY_DIRECT : DELAY) : 0)

/** Read the current song's sound, which has a track of its own. */
function read() {
  const track = audio.stream.getAudioTracks().at(-1)
  if (!track || !sending) return
  const { readable } = new MediaStreamTrackProcessor({ track, maxBufferSize: 2000 })
  worker.postMessage({ stream: readable }, [readable])
}

function send(on) {
  if (!audio || sending === on) return
  sending = on
  if (on) read()
  else worker.postMessage('stop')
}

/** Resolves when exclusive.cjs has let go of the sound device. */
let freed = () => {}
const release = () =>
  new Promise((resolve) => {
    freed = resolve
    // It plays what it holds first, which takes less than this.
    setTimeout(resolve, 3000)
    worker.postMessage('release')
  })

let turn = 0
/** Use the sound device, or the browser's output. */
async function route() {
  if (!audio) return
  const mine = ++turn
  const { context, element } = audio
  const use = enabled.exclusive && !audio.failed
  if (!use) {
    // The browser gets no sound, for good, from a device that is still held by
    // exclusive.cjs. The element waits as long as the context does.
    await context.suspend()
    if (mine !== turn) return
    send(false)
    await release()
    if (mine !== turn) return
  }
  await context.setSinkId(use ? { type: 'none' } : '')
  if (mine !== turn) return
  await context.resume()
  send(use && !element.paused)
}

/** What "View details" shows for the apps that exclusive.cjs found. */
function usersText(users) {
  if (!users) return 'Verse could not find out which apps are using your sound device.'
  if (!users.length) return 'No other app is using your sound device any more.'
  const line = ({ name, playing, recording }) => {
    const what = recording ? 'recording what it plays' : playing ? 'playing' : 'open, but not playing'
    return `${name === 'Deezer' ? 'Deezer itself' : name}: ${what}`
  }
  return ['Using your sound device:', ...users.map(line)].join('\n')
}

/** The song waits while the sound device gets silence. No more of that from the worker:
 *  it would come after the start of the song. */
let leading = 0
async function waitForLead(ms) {
  const mine = ++leading
  const routed = turn
  worker.postMessage({ hold: true })
  await audio?.context.suspend()
  await new Promise((resolve) => setTimeout(resolve, ms))
  if (mine !== leading) return
  leading = 0
  worker.postMessage({ hold: false })
  if (routed === turn) audio?.context.resume()
}

function hear({ data }) {
  if (data.type === 'lead') waitForLead(data.ms)
  else if (data.type === 'ahead') {
    if (leading) return
    // Nothing is lost: the element waits too.
    audio.context.suspend().then(() => setTimeout(() => audio.context.resume(), 60))
  } else if (data.type === 'open') {
    if (!data.alone && !told) {
      told = true
      say('Your sound device is in use, so Deezer shares it for now.', 12, [
        'View details',
        () => worker.postMessage('users'),
      ])
    }
  } else if (data.type === 'free') {
    freed()
  } else if (data.type === 'devices') {
    listed(data.devices, data.direct)
  } else if (data.type === 'users') {
    say(usersText(data.users), 20, ['Close', () => say('')])
  } else if (data.type === 'failed') {
    audio.failed = true
    say('Exclusive lossless could not use your sound device. Deezer plays normally.', 6)
    route()
  }
}

function start() {
  const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }))
  worker = new Worker(url)
  worker.onmessage = hear
  const { port1, port2 } = new MessageChannel()
  window.postMessage('verse-exclusive', location.origin, [port1])
  worker.postMessage({ out: port2 }, [port2])
  worker.postMessage({ lead: config.lead })
  worker.postMessage({ direct: (direct = config.direct) })
  worker.postMessage({ device: (device = config.output) })
}

// ------------------------------------------------------- the sound device

/** The one that exclusive.cjs was told to use, '' for the system's default. */
let device = ''
/** Whether it was told to go around PipeWire. */
let direct = false
on('config', () => {
  worker?.postMessage({ lead: config.lead })
  if (!worker || (device === config.output && direct === config.direct)) return
  if (direct !== config.direct) worker.postMessage({ direct: (direct = config.direct) })
  if (device !== config.output) worker.postMessage({ device: (device = config.output) })
  told = false
  if (!audio?.failed) return
  audio.failed = false
  route()
})

/** Hears which devices there are, once they were asked for. */
let listed = () => {}

/** Below the switch. */
BELOW.exclusive = (fields) => {
  const select = h('select', { 'aria-label': 'Output device' })
  const fill = (devices) => {
    const { output, outputName } = config
    select.replaceChildren(new Option('System default', ''))
    for (const { name, label } of devices || []) select.add(new Option(label, name))
    if (output && !devices?.some(({ name }) => name === output))
      select.add(new Option((outputName || output) + (devices ? ' (not connected)' : ''), output))
    select.value = output
  }
  fill(null)
  select.onchange = () => {
    config.output = select.value
    config.outputName = select.value && select.selectedOptions[0].text.replace(/ \(not connected\)$/, '')
    saveConfig()
    emit('config', 'output')
  }
  const around = settingControl({
    ...toggle('Direct ALSA output', 'direct'),
    about: 'Skips PipeWire. Your system volume has no effect, so turn your DAC or amp down first.',
  })
  listed = (devices, available) => {
    fill(devices)
    if (available) fields.append(around)
  }
  worker?.postMessage('devices')
  const lead = {
    ...range('Delay before playing', 'lead', 0, 2000, 100, ' ms'),
    about: 'For DACs that miss the start of a song when the sample rate changes.',
  }
  fields.append(settingRow('Output device', '', select), settingControl(lead))
}

/** Take the sound of `element`, and no more of the one before (audio-element.js). */
function take(element) {
  if (!element || audio?.element === element || !enabled.exclusive) return
  const before = audio
  quieted.delete(element)
  // Without a sink: opening the device here would keep it busy for a while.
  const context = before?.context || new AudioContext({ sinkId: { type: 'none' } })
  // Lets the page read sound that comes from another site.
  element.crossOrigin = 'anonymous'
  const source = context.createMediaElementSource(element)
  source.connect(context.destination)
  const stream = element.captureStream()
  const leave = new AbortController()
  const { signal } = leave
  audio = { element, context, source, stream, leave, ended: false, failed: before?.failed }
  stream.addEventListener('addtrack', read, { signal })

  element.addEventListener(
    'ended',
    () => {
      audio.ended = true
      if (sending) worker.postMessage('ended')
    },
    { signal },
  )
  const flush = () => {
    if (!audio.ended && sending) worker.postMessage('flush')
    audio.ended = false
  }
  element.addEventListener('seeking', flush, { signal })
  element.addEventListener('emptied', flush, { signal })
  element.addEventListener(
    'playing',
    () => {
      clearTimeout(pausing)
      if (enabled.exclusive && !audio.failed) send(true)
    },
    { signal },
  )
  element.addEventListener(
    'pause',
    () => {
      clearTimeout(pausing)
      pausing = setTimeout(() => audio.element.paused && send(false), PAUSE)
    },
    { signal },
  )

  if (!before) return route()
  clearTimeout(pausing)
  before.leave.abort()
  before.source.disconnect()
  // A song that is over is played to its end, one that was skipped is not.
  if (sending && !before.ended) worker.postMessage('flush')
  read()
}

// Deezer loads the next song in an element that never plays. The browser opens the
// sound device for it all the same, unless it is muted, and that keeps it in use.
const media = HTMLMediaElement.prototype
const { load } = media
const src = Object.getOwnPropertyDescriptor(media, 'src')
/** Muted by this. Once Deezer moves on to one, it is muted only if the user wants that. */
const quieted = new WeakSet()
function quiet(element) {
  if (element.isConnected || element.autoplay || element.muted || element === audio?.element) return
  element.muted = true
  quieted.add(element)
  element.addEventListener('play', () => quieted.has(element) && (element.muted = false), { once: true })
}
/** A song of another kind of file is loaded by its address alone. */
const quietSrc = {
  ...src,
  set(value) {
    if (audio) quiet(this)
    src.set.call(this, value)
  },
}
function loadQuietly() {
  quiet(this)
  return load.call(this)
}

mountModule('exclusive', () => {
  if (!window.verseExclusive) return
  media.load = loadQuietly
  Object.defineProperty(media, 'src', quietSrc)
  told = false
  if (!worker) start()
  if (audio) audio.failed = false
  // It may be another one than when this was turned off.
  take(audioElement())
  const unfollow = withAudioElement(take)
  if (audio) route()
  return () => {
    media.load = load
    Object.defineProperty(media, 'src', src)
    unfollow()
    clearTimeout(pausing)
    // `enabled` changes before this runs.
    route()
  }
})
