// Run in a temporary Electron profile: where the people behind a community sync
// are named. All network responses are fixtures.
const { app, BrowserWindow, session } = require('electron')
const assert = require('node:assert/strict')
const { writeFileSync } = require('node:fs')

const PAGE = `
<div id="page_player" style="position:fixed;bottom:0;left:0;right:0;height:80px">
  <div><div><button title="Add to playlist">+</button></div><div></div></div>
</div>`
const SDK = `
  const person = (username) => ({ username, url: 'https://spicylyrics.org/u/' + username })
  export const createClient = () => ({
    search: async () => ({ results: [{ id: 'x'.repeat(22), tier: 'exact' }] }),
    getLyrics: async () => ({
      source: 'spicy_lyrics', SongWriters: ['Writer'],
      UploadAttribution: { Uploader: person('uploader'), Maker: person('maker') },
      Content: [{ StartTime: 0, EndTime: 9, Text: 'A line' }],
    }),
  })`
const PLAYER = `
  localStorage.setItem('verse.desktop.publishableKey', 'sl_pk_example_only_not_a_key')
  localStorage.setItem('verse.cfg', '{"version":2,"makers":"Always"}')
  window.dzPlayer = {
    getCurrentSong: () => ({ SNG_ID: 1, SNG_TITLE: 'Song', ART_NAME: 'Artist', DURATION: 120 }),
    getPosition: () => 1,
    isPlaying: () => false,
  }`

function respond(request) {
  const { hostname, pathname } = new URL(request.url)
  const headers = { 'Access-Control-Allow-Origin': '*' }
  if (hostname === 'cdn.spicylyrics.org')
    return new Response(SDK, { headers: { ...headers, 'Content-Type': 'text/javascript' } })
  if (hostname === 'www.deezer.com' && pathname === '/')
    return new Response(PAGE, { headers: { 'Content-Type': 'text/html' } })
  return new Response('{}', { headers: { ...headers, 'Content-Type': 'application/json' } })
}

function step(name, actual, expected) {
  assert.deepEqual(actual, expected, name)
  console.log('ok', name)
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function main() {
  const isolated = session.fromPartition('verse-credits-test')
  isolated.protocol.handle('https', respond)
  const win = new BrowserWindow({
    show: false,
    width: 1300,
    height: 850,
    webPreferences: { session: isolated, contextIsolation: true, backgroundThrottling: false },
  })
  // Hovering needs a window on screen. It takes no keys from whoever is at the computer.
  win.showInactive()
  const run = (code) => win.webContents.executeJavaScript(code)
  const root = `document.querySelector('#verse-root').shadowRoot`
  await win.webContents.loadURL('https://www.deezer.com/')
  await run(PLAYER + '; 0')
  await run(require('../app/renderer.cjs')())
  await wait(1500)

  const choose = (value) =>
    run(`(() => {
      const root = ${root}
      if (!root.querySelector('#prefs').open) root.querySelector('#settings').click()
      const row = [...root.querySelectorAll('#fields label')].find((e) => /^Source and credits/.test(e.textContent))
      const select = row.querySelector('select')
      select.value = ${JSON.stringify(value)}
      select.dispatchEvent(new Event('input'))
      select.dispatchEvent(new Event('change'))
      root.querySelector('#prefs').close()
    })()`)
  /** What can be seen beside the lyrics, and below them. */
  const seen = () =>
    run(`(() => {
      const label = ${root}.querySelector('#source')
      const parts = label.matches('.turns') ? [...label.children] : [label]
      return [
        parts.filter((e) => getComputedStyle(e).visibility === 'visible').map((e) => e.textContent).join('|'),
        [...${root}.querySelectorAll('#lines .writers')].map((e) => e.textContent).join('|'),
      ]
    })()`)
  const picture = async (name) =>
    process.env.PICTURES &&
    writeFileSync(`${process.env.PICTURES}/${name}.png`, (await win.webContents.capturePage()).toPNG())
  const SOURCE = 'Spicy Lyrics'
  const PEOPLE = 'Uploader uploader · Maker maker'
  const WRITTEN = 'Written by: Writer'

  step('always', await seen(), [`${SOURCE} · ${PEOPLE}`, WRITTEN])
  const chosen = `${root}.querySelector('[data-setting=makers] select').value`
  await run(`${root}.querySelector('#settings').click()`)
  step('the choice by its old name is kept', await run(chosen), 'Above')
  await run(`${root}.querySelector('#prefs').close()`)

  await choose('Alternating')
  step('turns: the source first', await seen(), [SOURCE, WRITTEN])
  const point = async (selector) => {
    const [x, y] = await run(`(() => {
      const box = ${root}.querySelector('${selector}').getBoundingClientRect()
      return [Math.round(box.right - 10), Math.round(box.top + box.height / 2)]
    })()`)
    win.webContents.sendInputEvent({ type: 'mouseMove', x, y })
    await wait(500)
  }
  await point('#source')
  step('pointed at, the people', await seen(), [PEOPLE, WRITTEN])
  for (let i = 0; i < 10; i++) {
    await wait(500)
    assert.deepEqual(await seen(), [PEOPLE, WRITTEN], 'for as long as it is')
  }
  console.log('ok for as long as it is')
  await point('#lines')
  // Left during the people's turn, which began 4 seconds in.
  await wait(300)
  step('then the source, whoever had the turn', await seen(), [SOURCE, WRITTEN])
  await wait(2200)
  step('for a full turn', await seen(), [SOURCE, WRITTEN])
  await wait(2000)
  step('and they take turns again', await seen(), [PEOPLE, WRITTEN])
  await choose('Above')
  await choose('Alternating')
  const height = () => run(`${root}.querySelector('#source').offsetHeight`)
  const before = await height()
  await wait(4800)
  step('then the people', await seen(), [PEOPLE, WRITTEN])
  step('without moving anything', await height(), before)
  await picture('people')
  await wait(4000)
  step('and the source again', await seen(), [SOURCE, WRITTEN])
  await picture('source')
  await wait(4000)
  step('and so on', await seen(), [PEOPLE, WRITTEN])

  await run(`navigator.clipboard.writeText = async (text) => { navigator.copied = text }
    ${root}.querySelector('#source').dispatchEvent(new MouseEvent('dblclick'))`)
  await wait(300)
  step('double-click copies during a turn', await run('navigator.copied'), '/get-ttml id:' + 'x'.repeat(22))
  step('and says so', await run(`${root}.querySelector('#source').textContent`), 'Copied!')
  await wait(1700)
  step('then it goes on', await seen(), [SOURCE, WRITTEN])

  await choose('Below')
  const BELOW = ['', `${WRITTEN}|Source: Spicy Lyrics|Uploaded by: uploader|Made by: maker`]
  step('below, with the source', await seen(), BELOW)
  await wait(300)
  await picture('below')
  await run(`navigator.copied = ''
    ${root}.querySelector('#lines .source').dispatchEvent(new MouseEvent('dblclick'))`)
  await wait(300)
  step('double-click copies there too', await run('navigator.copied'), '/get-ttml id:' + 'x'.repeat(22))
  step('and says so there', await run(`${root}.querySelector('#lines .source').textContent`), 'Copied!')
  await wait(1700)
  step('then the source is back', await seen(), BELOW)
  await choose('Above')
  step('always, again', await seen(), [`${SOURCE} · ${PEOPLE}`, WRITTEN])
}

app
  .whenReady()
  .then(main)
  .then(() => app.exit(0))
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
