// Run with Electron and a temporary --user-data-dir. No live Deezer profile, and
// nothing is played. Add a file name to save pictures of the messages there.
const { app, BrowserWindow, session } = require('electron')
const { writeFileSync } = require('node:fs')
const renderer = require('../app/renderer.cjs')

const URL_DEEZER = 'https://www.deezer.com/'
const picture = process.argv.find((arg) => arg.endsWith('.png'))

const PAGE = `<!doctype html><body style="background:#121216;color:#fff">
<div class="page-topbar"><button aria-label="Notifications"></button><div data-testid="topbar-profile"></div></div>
<main id="page_content"></main><div id="page_player"></div>`

/** Runs in the page before Verse. Stands in for exclusive.cjs. */
function prepare() {
  localStorage.setItem('verse.modules.v1', JSON.stringify({ exclusive: true }))
  window.verseExclusive = true
  window.dzPlayer = { getCurrentSong: () => ({}), getPosition: () => 0, isPlaying: () => false }
  window.asked = 0
  window.addEventListener('message', ({ data, ports }) => {
    if (data !== 'verse-exclusive') return
    window.port = ports[0]
    window.port.onmessage = ({ data }) => {
      if (data !== 'users') return
      window.asked++
      window.port.postMessage({ type: 'users', users: window.users })
    }
  })
}

/** Runs in the page. */
async function exercise(step) {
  const notice = () => document.querySelector('#verse-root').shadowRoot.querySelector('#upload')
  const button = () => notice().querySelector('button')
  async function wait(label, condition) {
    for (let i = 0; i < 60; i++) {
      if (condition()) return
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    throw Error('Failed: ' + label + ', ' + notice()?.textContent)
  }
  const says = (text) => !notice().hidden && notice().firstChild?.data === text
  if (step === 0) {
    await wait('the port', () => window.port)
    window.port.postMessage({ type: 'open', alone: false })
    await wait('the message', () => says('Your sound device is in use, so Deezer shares it for now.'))
    if (button().textContent !== 'View details' || window.asked) throw Error('No button, or asked too early')
  } else if (step === 1) {
    window.users = [
      { name: 'Firefox', playing: true, recording: false },
      { name: 'Chromium (Discord)', playing: false, recording: false },
      { name: 'OBS', playing: true, recording: true },
      { name: 'Deezer', playing: true, recording: false },
    ]
    button().click()
    const lines = [
      'Using your sound device:',
      'Firefox: playing',
      'Chromium (Discord): open, but not playing',
      'OBS: recording what it plays',
      'Deezer itself: playing',
    ]
    await wait('the apps', () => says(lines.join('\n')))
    if (window.asked !== 1) throw Error('Asked ' + window.asked + ' times')
  } else {
    button().click()
    await wait('closed', () => notice().hidden)
    window.port.postMessage({ type: 'users', users: [] })
    await wait('nobody', () => says('No other app is using your sound device any more.'))
    window.port.postMessage({ type: 'users', users: null })
    await wait('unknown', () => says('Verse could not find out which apps are using your sound device.'))
  }
}

/** Runs in the page: Deezer goes from song to song of other kinds of files, each in a new
 *  element. All of it has to reach exclusive.cjs, at the song's rate. */
async function change() {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  /** Three seconds of sound as a WAV file. */
  function song(rate) {
    const count = rate * 3
    const view = new DataView(new ArrayBuffer(44 + count * 4))
    const text = (at, value) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
    text(0, 'RIFF')
    view.setUint32(4, 36 + count * 4, true)
    text(8, 'WAVEfmt ')
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true)
    view.setUint16(22, 2, true)
    view.setUint32(24, rate, true)
    view.setUint32(28, rate * 4, true)
    view.setUint16(32, 4, true)
    view.setUint16(34, 16, true)
    text(36, 'data')
    view.setUint32(40, count * 4, true)
    for (let i = 0; i < count * 2; i++) view.setInt16(44 + i * 2, 8000 * Math.sin((i >> 1) / 20), true)
    return URL.createObjectURL(new Blob([view], { type: 'audio/wav' }))
  }
  let rate = 0
  let heard = 0
  window.port.onmessage = ({ data }) => {
    if (data.rate) rate = data.rate
    else if (data instanceof Float32Array && data.some((sample) => Math.abs(sample) > 0.01)) heard += data.length / 2
  }
  const seen = []
  let element = new Audio()
  element.volume = 0.5
  element.src = song(44100)
  await element.play()
  for (const [next, muted] of [[44100], [96000], [48000, true], [0]]) {
    heard = 0
    await wait(600)
    seen.push([rate, heard > rate * 0.3 || element.muted, element.muted])
    if (!next) break
    const waiting = new Audio()
    waiting.src = song(next)
    if (!waiting.muted) throw Error('The next song could open the sound device')
    await wait(100)
    // As Deezer's player does.
    element.src = URL.createObjectURL(new MediaSource())
    element = waiting
    element.muted = !!muted
    element.volume = 0.5
    element.play()
    if (element.muted !== !!muted) throw Error('Muted differently than asked')
    await wait(100)
  }
  element.pause()
  const wanted = [
    [44100, true, false],
    [44100, true, false],
    [96000, true, false],
    [48000, true, true],
  ]
  if (JSON.stringify(seen) !== JSON.stringify(wanted)) throw Error('Heard ' + JSON.stringify(seen))
}

async function main() {
  const isolated = session.fromPartition('verse-exclusive-test')
  isolated.protocol.handle('https', ({ url }) =>
    url === URL_DEEZER
      ? new Response(PAGE, { headers: { 'Content-Type': 'text/html' } })
      : new Response('{}', { status: 404 }),
  )
  const win = new BrowserWindow({
    show: false,
    width: 1000,
    height: 500,
    webPreferences: {
      session: isolated,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      offscreen: true,
    },
  })
  win.webContents.debugger.attach('1.3')
  await win.loadURL(URL_DEEZER)
  await win.webContents.executeJavaScript(`(${prepare})()`)
  await win.webContents.executeJavaScript(renderer())
  for (const step of [0, 1, 2]) {
    await win.webContents.executeJavaScript(`(${exercise})(${step})`)
    if (!picture) continue
    // capturePage() stops answering for a window that is not shown.
    const repaint = setInterval(() => win.webContents.invalidate(), 50)
    const { data } = await win.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'png' })
    clearInterval(repaint)
    writeFileSync(picture.replace('.png', `-${step}.png`), Buffer.from(data, 'base64'))
  }
  await win.webContents.executeJavaScript(`(${change})()`, true)
  console.log('Exclusive lossless: the message, its details, Close and songs of other kinds of files passed')
}

app
  .whenReady()
  .then(main)
  .then(() => app.exit(0))
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
