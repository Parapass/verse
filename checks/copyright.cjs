// The copyright lines of an album page. Run with Electron and a temporary
// --user-data-dir. The page is a stand-in for the end of Deezer's album page,
// with texts as labels write them.
const { app, BrowserWindow, session } = require('electron')
const assert = require('node:assert/strict')
const renderer = require('../app/renderer.cjs')

const PAGE = `<!doctype html>
<div id="page_player">
  <div>
    <div><button title="Add to playlist">+</button></div>
    <div></div>
  </div>
</div>

<div id="album"></div>

<script>
  window.dzPlayer = {
    getCurrentSong: () => ({}),
    getPosition: () => 1,
    isPlaying: () => false,
  }

  const lines = () => [...document.querySelectorAll('#album p')]

  window.show = (release, recording) => {
    document.querySelector('#album').innerHTML =
      '<div class="catalog-legal-notice"><p></p><p></p></div>'
    lines()[0].textContent = release
    lines()[1].textContent = recording
  }
  window.shown = () => lines().map((line) => line.textContent)

  show('2026 shteppi', '2026 shteppi')
</script>`

// What the label sent, and what should be shown.
const CASES = [
  {
    name: 'symbols already there',
    sent: ['© 2001 Daft Life Limited', '℗ 2001 Daft Life Limited'],
    shown: ['© 2001 Daft Life Limited', '℗ 2001 Daft Life Limited'],
  },
  {
    name: 'in brackets, and one line missing',
    sent: ['', '(P) 2013 Daft Life Limited'],
    shown: ['', '℗ 2013 Daft Life Limited'],
  },
  {
    name: 'no year',
    sent: ['XL Recordings Ltd', 'XL Recordings Ltd'],
    shown: ['© XL Recordings Ltd', '℗ XL Recordings Ltd'],
  },
  {
    name: 'words and letters',
    sent: ['Copyright (c) 2020 A', 'P 2020 B'],
    shown: ['© 2020 A', '℗ 2020 B'],
  },
  {
    name: 'both in one line',
    sent: ['(C) & (P) 2019 A', '℗ and © 2019 A'],
    shown: ['© & ℗ 2019 A', '© & ℗ 2019 A'],
  },
  {
    name: 'names stay whole',
    sent: ['Copyright Control', 'P Money and Co'],
    shown: ['© Copyright Control', '℗ P Money and Co'],
  },
]

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function respond(request) {
  if (new URL(request.url).pathname !== '/') return new Response('{}')
  return new Response(PAGE, { headers: { 'Content-Type': 'text/html;charset=utf-8' } })
}

/** Runs in the page: click the module's switch in Verse settings. */
function clickSwitch() {
  const root = document.querySelector('#verse-root').shadowRoot
  root.querySelector('[title="Verse settings"]').click()

  const tabs = [...root.querySelectorAll('#prefs nav button')]
  tabs.find((tab) => tab.textContent === 'Modules').click()

  root.querySelector('input[data-module=tweaks]').click()
}

async function main() {
  const isolated = session.fromPartition('verse-copyright-test')
  isolated.protocol.handle('https', respond)

  const window = new BrowserWindow({
    show: false,
    webPreferences: { session: isolated, contextIsolation: true, backgroundThrottling: false },
  })
  const run = (code) => window.webContents.executeJavaScript(code)

  /** Wait up to three seconds for the page to show these lines. */
  async function expect(name, lines) {
    let shown
    for (let i = 0; i < 30; i++) {
      shown = await run('shown()')
      if (JSON.stringify(shown) === JSON.stringify(lines)) break
      await wait(100)
    }
    assert.deepEqual(shown, lines, name)
    console.log('ok', name)
  }

  await window.webContents.loadURL('https://www.deezer.com/')
  await run(renderer())
  await expect('no symbols from the label', ['© 2026 shteppi', '℗ 2026 shteppi'])

  for (const { name, sent, shown } of CASES) {
    await run(`show(...${JSON.stringify(sent)})`)
    await expect(name, shown)
  }

  // What is on the page when the next frame is drawn.
  const drawn = await run(`new Promise((resolve) => {
    show('2024 New', '2024 New')
    requestAnimationFrame(() => resolve(shown()))
  })`)
  assert.deepEqual(drawn, ['© 2024 New', '℗ 2024 New'])
  console.log('ok the symbols are there from the first frame')

  await run(`document.querySelector('#album p').firstChild.nodeValue = '1999 Next'`)
  await expect('another album in the same place', ['© 1999 Next', '℗ 2024 New'])

  await run(`(${clickSwitch})()`)
  await expect('off: as Deezer wrote them', ['1999 Next', '2024 New'])
}

app
  .whenReady()
  .then(main)
  .then(() => app.quit())
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
