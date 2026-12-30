// Run with Electron and a temporary --user-data-dir. No live Deezer profile.
const { app, BrowserWindow, session } = require('electron')
const renderer = require('../app/renderer.cjs')

const URL_DEEZER = 'https://www.deezer.com/'

const PAGE = `<!doctype html>
<div class="page-topbar">
  <button aria-label="Notifications"></button>
  <div data-testid="topbar-profile"></div>
</div>
<main id="page_content"></main>
<div role="row">
  <button id="microphone"><svg data-testid="MicrophoneIcon"></svg></button>
</div>
<div id="page_player">
  <div>
    <div><button title="Add to playlist">+</button></div>
    <div><button id="native" title="Show lyrics" style="display:inline-flex">Native</button></div>
  </div>
</div>`

const PLAYER = `
  window.dzPlayer = {
    getCurrentSong: () => ({ SNG_ID: 1, SNG_TITLE: 'Song', ART_NAME: 'Artist', DURATION: 120 }),
    getPosition: () => 1,
    isPlaying: () => false,
  }
  void 0`

/** Runs in the page: switch modules off, and after a reload on again. */
async function exercise(reloaded) {
  const OTHERS = ['menu', 'tweaks']
  const html = document.documentElement

  // ------------------------------------------------------- looking around

  const native = () => document.getElementById('native')
  const microphone = () => document.getElementById('microphone')
  const find = (title) => document.querySelector(`#page_player button[title="${title}"]`)
  const settings = () => document.querySelector('.page-topbar button[aria-label="Verse settings"]')
  const panel = () => document.querySelector('#verse-root').shadowRoot.querySelector('section')
  const verseButtons = () => document.querySelectorAll('#page_player [data-verse-button]')

  const visible = (node) => !!node?.getClientRects().length
  const margin = () => parseFloat(getComputedStyle(document.querySelector('#page_content')).marginRight)

  async function wait(label, condition) {
    for (let i = 0; i < 80; i++) {
      if (condition()) return
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    throw Error('Failed: ' + label)
  }

  // -------------------------------------------------------- the switches

  await wait('settings in the top bar', () => visible(settings()))
  const root = document.querySelector('#verse-root').shadowRoot
  const toggle = (name) => root.querySelector(`input[data-module="${name}"]`)

  async function set(name, value) {
    if (!visible(toggle(name))) {
      if (!root.querySelector('#prefs').open) settings().click()
      await wait('settings open', () => root.querySelector('#prefs').open)

      const tabs = [...root.querySelectorAll('#prefs nav button')]
      tabs.find((tab) => tab.textContent === 'Modules').click()
    }

    await wait(name + ' checkbox', () => visible(toggle(name)))
    if (toggle(name).checked !== value) toggle(name).click()
    await wait(name + ' state', () => toggle(name)?.checked === value)
  }

  // ------------------------------------------------- what should be there

  async function expectOff() {
    await wait('native lyrics restored', () => visible(native()) && visible(microphone()) && !visible(find('Lyrics')))
    await wait(
      'sidebar disabled and content width restored',
      () =>
        !visible(panel()) &&
        !html.hasAttribute('data-verse-side') &&
        !html.style.getPropertyValue('--verse-space') &&
        margin() === 0,
    )
  }

  const expectOn = () =>
    wait('Verse lyrics replaces native button', () => visible(find('Lyrics')) && !visible(native()) && visible(panel()))

  // ------------------------------------------------------- after a reload

  if (reloaded) {
    await expectOff()
    if (verseButtons().length) throw Error('Disabled modules returned')

    for (const id of OTHERS) await set(id, true)
    await set('sidebar', true)
    await wait('sidebar restored independently', () => visible(panel()) && visible(native()))

    await set('lyrics', true)
    await expectOn()
    return
  }

  // -------------------------------------------------------- the first time

  await expectOn()
  await wait('sidebar reflow', () => margin() > 0 && html.hasAttribute('data-verse-side'))
  if (document.querySelector('[data-verse-button="side"]')) throw Error('The sidebar has a button')

  // It is there for as long as its module is on.
  const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  escape()
  if (panel().className !== 'side') throw Error('Escape closed the sidebar')
  for (const close of [escape, () => root.querySelector('#close').click(), () => find('Lyrics').click()]) {
    find('Lyrics').click()
    await wait('lyrics page', () => panel().className === 'lyrics')
    close()
    await wait('back to the sidebar', () => panel().className === 'side' && margin() > 0)
  }

  await set('lyrics', false)
  await wait('sidebar independent of lyrics', () => visible(panel()) && margin() > 0)

  await set('sidebar', false)
  await expectOff()

  await set('menu', false)

  // The Tweaks page has a switch for each.
  await set('tweaks', true)
  const openTab = (name) =>
    [...root.querySelectorAll('#prefs nav button')].find((tab) => tab.textContent === name).click()
  const flip = (id) => toggle(id).click()
  openTab('Tweaks')
  if (root.querySelectorAll('#fields input[data-module]').length !== 10) throw Error('Tweaks are missing')
  await wait('track details button', () => visible(find('Track details')) && html.hasAttribute('data-verse-rail'))
  flip('details')
  await wait('track details off', () => !visible(find('Track details')) && html.hasAttribute('data-verse-rail'))
  flip('top links copyright rail')
  await wait('player scrollbar off', () => !html.hasAttribute('data-verse-rail'))
  flip('details')
  flip('top links copyright rail')
  await wait('both on again', () => visible(find('Track details')) && html.hasAttribute('data-verse-rail'))

  // The quality, once the playing song's own data (a FLAC header) tells it.
  const quality = () => document.querySelector('#page_player [data-verse-quality]')
  if (quality()) throw Error('A quality without a song')
  const header = new Uint8Array(60)
  header.set([0x64, 0x66, 0x4c, 0x61]) // dfLa, then 24-bit / 96 kHz
  header.set([0x17, 0x70, 0x03, 0x70], 22)
  const source = new MediaSource()
  const audio = new Audio(URL.createObjectURL(source))
  audio.volume = 0.5
  await new Promise((resolve) => (source.onsourceopen = resolve))
  source.addSourceBuffer('audio/mp4; codecs="flac"').appendBuffer(header)
  await wait('quality in the bar', () => visible(quality()) && quality().textContent === 'FLAC, 24-bit / 96 kHz')
  if (quality().nextElementSibling !== find('Lyrics') && find('Lyrics')) throw Error('Quality is not beside Lyrics')
  flip('quality')
  await wait('quality off', () => !quality())
  flip('quality')
  await wait('quality on again', () => visible(quality()))

  root.querySelector('#prefs').close()

  for (const id of OTHERS) await set(id, false)
  await wait(
    'only settings remain',
    () => !verseButtons().length && visible(settings()) && !html.hasAttribute('data-verse-rail'),
  )
}

function respond(request) {
  if (request.url !== URL_DEEZER) return new Response('{}', { status: 404 })
  return new Response(PAGE, { headers: { 'Content-Type': 'text/html' } })
}

async function main() {
  const isolated = session.fromPartition('verse-modules-test')
  isolated.protocol.handle('https', respond)

  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 800,
    webPreferences: {
      session: isolated,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })
  const page = win.webContents

  for (const reloaded of [false, true]) {
    await page.loadURL(URL_DEEZER)
    await page.executeJavaScript(PLAYER)
    await page.executeJavaScript(renderer())
    await page.executeJavaScript(`(${exercise})(${reloaded})`)
  }
  console.log('Module controls, native lyrics, sidebar reflow and persistence passed')
}

app
  .whenReady()
  .then(main)
  .then(() => app.exit(0))
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
