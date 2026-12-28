// Run in a temporary Electron profile. All page responses are fixtures.
const { app, BrowserWindow, session } = require('electron')

const PAGE = `
<div id="page_player">
  <div>
    <div><button title="Add to playlist">+</button></div>
    <div></div>
  </div>
</div>`

// Stands in for Spicy Lyrics' own script.
const SDK = `
  export const createClient=()=>({
    search:async()=>({results:[{id:"x".repeat(22),tier:"exact"}]}),
    getLyrics:async()=>({source:"apple_music",Content:[{StartTime:0,Text:"Fixture lyrics"}]})
  })`

const PLAYER = `
  window.dzPlayer={
    getCurrentSong:()=>({SNG_ID:1,SNG_TITLE:'Song',ART_NAME:'Artist',DURATION:120}),
    getPosition:()=>1,
    isPlaying:()=>false
  };
  localStorage.setItem('verse.desktop.publishableKey','sl_pk_example_only_not_a_key')`

function respond(request) {
  const url = new URL(request.url)

  if (url.hostname === 'cdn.spicylyrics.org') {
    return new Response(SDK, {
      headers: { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' },
    })
  }
  if (url.pathname !== '/') {
    return new Response('{}', { headers: { 'Content-Type': 'application/json' } })
  }
  return new Response(PAGE, { headers: { 'Content-Type': 'text/html' } })
}

async function main() {
  const isolated = session.fromPartition('verse-test')
  isolated.protocol.handle('https', respond)

  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      session: isolated,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })
  const page = win.webContents

  await page.loadURL('https://www.deezer.com/')
  console.log('Preferences API:', typeof page.getLastWebPreferences)

  await page.executeJavaScript(PLAYER)
  await page.executeJavaScript(require('../app/renderer.cjs')())
  await new Promise((resolve) => setTimeout(resolve, 1300))

  const output = await page.executeJavaScript(
    'document.querySelector("#verse-root").shadowRoot.querySelector("#lines").textContent',
  )
  console.log(output)
  app.exit(output.includes('Fixture lyrics') ? 0 : 1)
}

app
  .whenReady()
  .then(main)
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
