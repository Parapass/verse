// Saves pictures of all of Verse on the real deezer.com, signed out, to compare
// with Deezer around it. Needs the internet. The windows must be shown to be
// painted; --ozone-platform=headless keeps them off the screen:
//   electron checks/design.cjs --ozone-platform=headless --user-data-dir=<temporary folder> --out=<folder>
const { app, BrowserWindow, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const renderer = require('../app/renderer.cjs')

const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3)
const out = path.resolve(option('out') || 'design-shots')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const SONG = {
  SNG_ID: '3135556',
  SNG_TITLE: 'Harder, Better, Faster, Stronger',
  ART_NAME: 'Daft Punk',
  ART_ID: '27',
  ALB_ID: '302127',
  ALB_TITLE: 'Discovery',
  DURATION: 224,
  ISRC: 'GBDUW0000059',
  PROVIDER_ID: '3',
}
const LINES = [
  'A first line of made-up words',
  'A second one that is being sung',
  'And a third (with a voice behind)',
  'Then the last',
]
const ROWS = LINES.map((text, i) => {
  const at = i < 2 ? 1 + i * 3 : 20 + i * 6
  const words = text.split(' ').map((word, n) => ({ text: word + ' ', at: at + n * 0.7, end: at + n * 0.7 + 0.6 }))
  return { text, at, end: at + 3, words }
})

/** Before Verse: a song that stands still, and its lyrics. */
const prepare = (song, rows, config) => `
  document.querySelectorAll('body [class*=cookie], body [id*=cookie], body [id*=gdpr], #didomi-host').forEach((e) => e.remove())
  document.body.classList.remove('cookie-modal-prevent-scroll')
  // Deezer's banner about this browser, which its desktop app does not show.
  const banner = [...document.querySelectorAll('body *')].find((e) => !e.children.length && /support this version of your browser/.test(e.textContent))
  for (let e = banner; e && e !== document.body; e = e.parentElement) {
    if (/fixed|absolute|sticky/.test(getComputedStyle(e).position) || e.parentElement.children.length > 2) { e.remove(); break }
  }
  const cover = document.querySelector('[data-testid=album-cover] img')?.src.match(/cover\\/([0-9a-f]+)/)?.[1]
  Object.assign(window.dzPlayer, {
    getCurrentSong: () => ({ ...${JSON.stringify(song)}, ALB_PICTURE: cover }),
    getPosition: () => 12.1, isPlaying: () => false, getContext: () => ({}),
  })
  localStorage.setItem('verse.ttml.${song.SNG_ID}', ${JSON.stringify(JSON.stringify({ rows, writers: ['A Writer'] }))})
  localStorage.setItem('verse.cfg', ${JSON.stringify(JSON.stringify(config))})
  localStorage.setItem('verse.modules.v1', '{"menu":false}')
  void 0`

async function main() {
  fs.mkdirSync(out, { recursive: true })
  const looks = [
    ['dark', 'dark', { version: 2 }],
    ['light', 'light', { version: 2 }],
    ['dark-white', 'dark', { version: 2, accent: 'White' }],
    ['dark-green', 'dark', { version: 2, accent: 'Green', bg: 'Kawarp' }],
  ]
  // Each look has its own window and profile, so they go side by side.
  const capture = async ([name, theme, config]) => {
    const win = new BrowserWindow({
      width: 1400,
      height: 900,
      webPreferences: {
        session: session.fromPartition('design-' + name),
        backgroundThrottling: false,
      },
    })
    const run = (code) =>
      win.webContents
        .executeJavaScript(
          `(()=>{try{return {value:(0,eval)(${JSON.stringify(code)})}}catch(e){return {error:String(e.stack)}}})()`,
        )
        .then((r) => {
          if (r.error) throw Error(r.error + '\n' + code.slice(0, 200))
          return r.value
        })
    const root = "document.querySelector('#verse-root').shadowRoot"
    const shot = async (what) => {
      await sleep(700)
      // capturePage() gives an empty picture without a display.
      // It waits for the next frame, which a page standing still never draws.
      const repaint = setInterval(() => win.webContents.invalidate(), 50)
      const { data } = await win.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'png' })
      clearInterval(repaint)
      fs.writeFileSync(path.join(out, `${name}-${what}.png`), Buffer.from(data, 'base64'))
    }
    await win.loadURL('https://www.deezer.com/en/album/302127')
    win.webContents.debugger.attach()
    await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
      width: 1400,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await sleep(6000)
    await run(prepare(SONG, ROWS, config))
    await run(
      `document.documentElement.dataset.theme = '${theme}'; document.body.className = document.body.className.replace(/chakra-ui-\\w+/, 'chakra-ui-${theme}')`,
    )
    await run(renderer())
    await sleep(1500)
    await sleep(1500)
    await shot('sidebar')
    await run(`${root}.querySelector('main').scrollTop = 9999`)
    await shot('credits')
    await run(`${root}.querySelector('main').scrollTop = 0`)
    await run(`document.querySelector('button[title="Verse settings"]').click()`)
    for (const page of ['Lyrics', 'Appearance', 'This song', 'Tweaks', 'Modules']) {
      await run(`[...${root}.querySelectorAll('#prefs nav button')].find((b) => b.textContent === '${page}').click()`)
      await shot('settings-' + page.toLowerCase().replace(' ', '-'))
      await run(`${root}.querySelector('#fields').scrollTop = 9999`)
      await shot('settings-' + page.toLowerCase().replace(' ', '-') + '-end')
    }
    await run(
      `${root}.querySelector('#prefs').close(); document.querySelector('button[title="Track details"]').click()`,
    )
    await shot('details')
    await run(`${root}.querySelector('#trackInfo').close(); document.querySelector('button[title="Lyrics"]').click()`)
    await shot('lyrics')
    await run(`${root}.querySelector('#close').click()`)
    await sleep(500)
    await run(`${root}.querySelector('#lines').className = 'notice'
      ${root}.querySelector('#lines').innerHTML = '<p>Can’t load lyrics right now. Check your connection, then retry</p><button>Retry</button>'; 0`)
    await shot('notice')
    win.destroy()
  }
  await Promise.all(looks.map(capture))
}

app.on('window-all-closed', () => {})
setTimeout(() => {
  console.error('Took too long')
  app.exit(1)
}, 60000)
app
  .whenReady()
  .then(main)
  .then(() => app.exit(0))
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
