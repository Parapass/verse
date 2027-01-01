// Run with Electron and a temporary --user-data-dir. No live Deezer profile. What the page
// tells app/broadcast.cjs for scrobbling and Discord, and their settings.
// Add a file name to save a picture of the settings there, which needs a display.
const { app, BrowserWindow, session } = require('electron')
const assert = require('node:assert/strict')
const { writeFileSync } = require('node:fs')
const renderer = require('../app/renderer.cjs')

const picture = process.argv.find((arg) => arg.endsWith('.png'))
const PAGE = `<!doctype html><body style="background:#121216">
<div class="page-topbar"><button aria-label="Notifications"></button><div data-testid="topbar-profile"></div></div>
<div id="page_player" style="position:fixed;bottom:0;height:80px;width:100%">
  <div>
    <div><button title="Add to playlist">+</button></div>
    <div><button id="native" title="Show lyrics" style="display:inline-flex">Native</button></div>
  </div>
</div>`

/** Runs in the page before Verse: a player whose time the check sets. */
function prepare() {
  window.song = {
    SNG_ID: '5',
    SNG_TITLE: 'Song',
    ART_NAME: 'Artist',
    ISRC: 'GBDUW0000059',
    ALB_TITLE: 'Album',
    DURATION: '100',
  }
  window.sound = { currentTime: 0, paused: false, duration: 100 }
  window.dzPlayer = {
    getCurrentSong: () => window.song,
    getPosition: () => window.sound.currentTime,
    isPlaying: () => !window.sound.paused,
  }
}
/** Runs in the page: hears `seconds` of the song. */
function hear(seconds) {
  if (!window.element) {
    window.element = new Audio()
    window.element.volume = 0.5
    for (const name of ['currentTime', 'paused', 'duration'])
      Object.defineProperty(window.element, name, { get: () => window.sound[name] })
  }
  for (let i = 0; i < seconds; i++) {
    window.sound.currentTime++
    window.element.dispatchEvent(new Event('timeupdate'))
  }
}

async function main() {
  const isolated = session.fromPartition('verse-broadcast-test')
  isolated.protocol.handle(
    'https',
    ({ url }) => new Response(url.endsWith('.com/') ? PAGE : '{}', { headers: { 'Content-Type': 'text/html' } }),
  )
  const win = new BrowserWindow({
    show: !!picture,
    width: 1280,
    height: 800,
    webPreferences: { session: isolated, contextIsolation: true, backgroundThrottling: false },
  })
  const run = (code) => win.webContents.executeJavaScript(code)
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  await win.loadURL('https://www.deezer.com/')
  await run(`(${prepare})()`)
  await run(renderer())
  await wait(900)

  const ask = () => run('window.verseBroadcast()')
  const root = `document.querySelector('#verse-root').shadowRoot`
  const toggle = (id) => run(`${root}.querySelector('input[data-module="${id}"]').click()`)
  const text = () => run(`${root}.querySelector('#fields').innerText`)
  const button = (name) => run(`${root}.querySelector('#fields [aria-label="${name}"]').click()`)

  await run(`(${hear})(60)`)
  assert.equal(await ask(), null, 'Off until turned on')
  await run(`document.querySelector('[aria-label="Verse settings"]').click()
    ;[...${root}.querySelectorAll('#prefs nav button')].find((each) => each.textContent === 'Sharing').click()`)
  await toggle('scrobble')
  const service = { available: true, account: '', waiting: 0, connecting: false, problem: '' }
  const services = (first) => [
    { ...service, id: 'lastfm', name: 'Last.fm', ...first },
    { ...service, id: 'scrobblenow', name: 'scrobble.now' },
  ]
  const tell = (first, missing = false) =>
    run(
      `window.verseBroadcastState(${JSON.stringify({ services: services(first), discord: { available: true, missing } })})`,
    )
  await tell()
  assert.match(await text(), /Last\.fm\s+Not connected/)
  await button('Connect Last.fm')
  let said = await ask()
  assert.deepEqual([said.scrobble, said.share, said.song], [true, false, null])
  assert.deepEqual(said.events, [{ type: 'connect', service: 'lastfm' }])
  await run(
    `${root}.querySelector('[data-service=lastfm]').disabled = false; ${root}.querySelector('[data-service=lastfm]').focus()`,
  )
  await tell({ connecting: true })
  assert.equal(await run(`${root}.activeElement.ariaLabel`), 'Cancel Last.fm')
  assert.match(await text(), /Allow Verse in your browser/)
  await tell({ account: 'me', waiting: 2 })
  assert.match(await text(), /Connected as me\. 2 plays to send/)

  // From 60 on, so half of it is heard only after the song starts again.
  await run(`(${hear})(39)`)
  said = await ask()
  assert.deepEqual(
    said.events.map(({ type }) => type),
    ['playing'],
  )
  assert.equal(said.events[0].song.title, 'Song')
  await run(`window.sound.currentTime = 0; (${hear})(49)`)
  assert.deepEqual(
    (await ask()).events.map(({ type }) => type),
    ['playing'],
  )
  await run(`(${hear})(30)`)
  const [played, ...more] = (await ask()).events
  assert.deepEqual([played.type, played.song.artist, more.length], ['played', 'Artist', 0])
  assert.ok(Math.abs(played.at - Date.now()) < 10000)

  // A song of another kind of file plays in a new element, as in Deezer's player.
  await run(`{ const old = window.element
    window.song = { ...window.song, SNG_ID: '6', SNG_TITLE: 'Next' }
    window.element = null
    old.src = URL.createObjectURL(new MediaSource())
    window.sound.currentTime = 0
    ;(${hear})(0) }`)
  await wait(900)
  await run(`(${hear})(60)`)
  const next = (await ask()).events.map(({ type, song }) => [type, song.title])
  assert.deepEqual(next, [
    ['playing', 'Next'],
    ['played', 'Next'],
  ])
  await run('window.sound.currentTime = 79')

  await toggle('discord')
  await tell({ account: 'me' }, true)
  assert.match(await text(), /Discord isn’t open/)
  await tell({ account: 'me' })
  assert.doesNotMatch(await text(), /Discord isn’t/)
  said = await ask()
  assert.deepEqual([said.share, said.song.album, said.position], [true, 'Album', 79])
  assert.equal(said.song.line, 'Artist')
  await run(`{ const choice = ${root}.querySelector('[data-setting=discordLine] select')
    choice.value = 'Song'
    choice.dispatchEvent(new Event('input')) }`)
  assert.equal((await ask()).song.line, 'Song')
  assert.deepEqual([said.song.time, said.song.button, said.song.spotifyButton], [true, true, true])
  assert.equal(said.song.isrc, 'GBDUW0000059')
  await run(`${root}.querySelector('[data-setting=discordTime] input').click()`)
  assert.equal((await ask()).song.time, false)
  await run(`${root}.querySelector('[data-setting=discordTime] input').click()`)
  await run('window.sound.paused = true')
  assert.equal((await ask()).song, null, 'Nothing while paused')
  // Every row of Discord's as high, and its controls ending at one line.
  const rows = await run(`[...${root}.querySelectorAll('#fields .nested > *')].slice(-4).map((row) => {
    const { height } = row.getBoundingClientRect()
    return [height, row.lastElementChild?.getBoundingClientRect().right]
  })`)
  assert.equal(new Set(rows.map(String)).size, 1, JSON.stringify(rows))
  if (picture) {
    await run(
      `${root}.querySelector('[data-module=discord]').scrollIntoView({ block: '${process.env.PART || 'end'}' })`,
    )
    await wait(500)
    writeFileSync(picture, (await win.webContents.capturePage()).toPNG())
  }
  await toggle('discord')
  await toggle('scrobble')
  assert.equal((await ask()).share, false, 'Once more, to end the status')
  assert.equal(await ask(), null)
  console.log('Scrobbling and Discord: plays, sign-ins and settings passed')
}

app.on('window-all-closed', () => {})
setTimeout(() => {
  console.error('Took too long')
  app.exit(1)
}, 40000)
app
  .whenReady()
  .then(main)
  .then(() => app.exit(0))
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
