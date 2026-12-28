// Standalone metadata check. Run with Electron, separate from Deezer and Verse.
const tracks = [
  'Baldpate Driver',
  'Closet',
  "The Razor's Apple",
  'Woohoo',
  'Linda Claire',
  'Kiss the Ladder',
  'Enjoy',
  'Backstairs Breathing',
  'Foreign',
]
const album = '/album/0hm7PiBu72tRliLqLfiKy1'

// Executed only on the test album. Read rendered grid cells, never the login
// form, cookies, player internals, network responses or browser storage.
function visibleRows(path, titles) {
  if (location.origin !== 'https://open.spotify.com' || !location.pathname.includes(path)) return null
  const main = document.querySelector('main') || document.querySelector('[role="main"]') || document.body
  const rows = []
  const normalize = (s) => s.trim().replace(/[’‘]/g, "'").toLowerCase()
  const lines = main.innerText
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
  for (const title of titles) {
    const idx = lines.findIndex((line) => normalize(line) === normalize(title))
    if (idx === -1) continue
    const values = []
    for (const line of lines.slice(idx + 1, idx + 9)) {
      if (/^\d+:\d\d$/.test(line) || /^\d{1,2}$/.test(line) || titles.some((t) => normalize(t) === normalize(line)))
        break
      if (/^<?[0-9][0-9,.\s]{2,}$/.test(line)) values.push(line)
    }
    rows.push({ title, values })
  }
  const text = document.body?.innerText || ''
  return {
    layout: {
      width: document.body?.clientWidth,
      warning:
        /browser.{0,30}(unsupported|not supported|doesn.t support)|unsupported browser|protected content|enable secure playback/i.test(
          text,
        ),
      installPrompt: /get the app|open app|open in (the )?app|download the app/i.test(text),
      loggedOutControls: /^(log in|sign up)$/im.test(text),
      hasLibrary: /your library/i.test(text),
      embedded: window.top !== window.self,
      hasGrid: !!main.querySelector('[role="grid"]'),
      countLabels: (text.match(/\bplays\b/gi) || []).length,
      songList: main.querySelector('a[href*="/track/"]')?.closest('[role],li,tr')?.tagName,
    },
    rows,
    headers: lines.filter((l) => /^(Plays|Title|Duration|Streams|#)$/i.test(l)),
    login: !!document.querySelector('[data-testid="login-button"]'),
    diagnostics: [
      lines.length,
      main.querySelectorAll('[role="row"]').length,
      main.querySelectorAll('[data-testid="tracklist-row"]').length,
      main.querySelectorAll('a[href*="/track/"]').length,
    ],
  }
}

function parseCount(value) {
  const clean = value.replace(/[\s\u00a0\u202f]/g, '')
  if (/^<1[.,]?000$/.test(clean)) return '<1,000'
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d{3})+)$/.test(clean)) return null
  const count = Number(clean.replace(/[.,]/g, ''))
  return Number.isSafeInteger(count) ? count : null
}

function collect(snapshot, counts) {
  const normalize = (text) => text.replace(/[’‘]/g, "'").trim().toLowerCase()
  for (const { title, values } of snapshot.rows) {
    const track = tracks.find((name) => normalize(name) === normalize(title))
    if (!track || values.length !== 1) continue
    const value = parseCount(values[0])
    if (value !== null) counts.set(track, value)
  }
}

async function main() {
  const { app, BrowserWindow, Menu, session } = require('electron')
  const path = require('node:path')
  const fs = require('node:fs')
  const dir = path.join(app.getPath('appData'), 'Verse', 'spotify-album-test')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  app.setPath('userData', dir)
  app.setPath('sessionData', dir)
  if (!app.requestSingleInstanceLock()) return app.quit()
  await app.whenReady()
  const profile = session.fromPartition('persist:album-test')
  profile.setPermissionRequestHandler((_web, _permission, callback) => callback(false))
  profile.setPermissionCheckHandler(() => false)
  profile.on('will-download', (event) => event.preventDefault())
  const win = new BrowserWindow({
    width: 1600,
    height: 1000,
    title: 'Verse • Spotify album test',
    webPreferences: {
      session: profile,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: false,
    },
  })
  const contents = win.webContents
  const allowed = (url) => {
    try {
      const target = new URL(url)
      return (
        target.protocol === 'https:' &&
        ['accounts.spotify.com', 'open.spotify.com', 'www.spotify.com'].includes(target.hostname)
      )
    } catch {
      return false
    }
  }
  contents.setWindowOpenHandler(({ url }) => {
    if (allowed(url)) void contents.loadURL(url).catch(() => {})
    return { action: 'deny' }
  })
  for (const event of ['will-navigate', 'will-redirect'])
    contents.on(event, (e, url) => {
      if (!allowed(url)) e.preventDefault()
    })
  contents.on('did-finish-load', () => {
    const url = new URL(contents.getURL())
    console.log('Loaded', url.hostname, url.pathname.includes(album) ? 'test album' : 'other page')
  })
  const counts = new Map()
  const target = 'https://open.spotify.com' + album
  const openAlbum = () =>
    contents.loadURL(target).catch(() => console.log('Navigation interrupted. Use the Album test menu to retry.'))
  let busy = false
  let previous = ''
  let timer
  win.on('page-title-updated', (e) => e.preventDefault())
  async function check() {
    if (busy || win.isDestroyed()) return
    const url = new URL(contents.getURL() || 'about:blank')
    if (url.origin !== 'https://open.spotify.com' || !url.pathname.includes(album)) {
      win.setTitle('Verse album test — ' + url.hostname + ' — Ctrl+Shift+A returns to test album')
      return
    }
    busy = true
    try {
      const snapshot = await contents.executeJavaScript(
        '(' + visibleRows.toString() + ')(' + JSON.stringify(album) + ',' + JSON.stringify(tracks) + ')',
      )
      if (!snapshot || win.isDestroyed()) return
      collect(snapshot, counts)
      const state = JSON.stringify({
        layout: snapshot.layout,
        headers: snapshot.headers,
        diagnostics: snapshot.diagnostics,
        loginButton: snapshot.login,
        rows: snapshot.rows.length,
        columns: [...new Set(snapshot.rows.map((r) => r.values.length))],
        counts: Object.fromEntries(counts),
      })
      if (state !== previous) {
        console.log(state)
        previous = state
      }
      win.setTitle(
        'Verse album test — ' +
          counts.size +
          '/' +
          tracks.length +
          ' counts — ' +
          (counts.size === tracks.length
            ? 'Complete'
            : snapshot.login
              ? 'Log in on Spotify'
              : snapshot.rows.length && !snapshot.layout.hasGrid
                ? 'Simplified view — no Plays column'
                : 'Scroll through the album'),
      )
      if (counts.size === tracks.length) clearInterval(timer)
    } catch {
      console.log('Album view changed during check')
    } finally {
      busy = false
    }
  }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Album test',
        submenu: [
          { label: 'Return to Fleshwater album', accelerator: 'CmdOrCtrl+Shift+A', click: openAlbum },
          { label: 'Check visible rows', click: check },
          { role: 'reload' },
          { role: 'zoomOut' },
          { role: 'zoomIn' },
          { role: 'resetZoom' },
          {
            label: 'Clear test session and quit',
            click: async () => {
              clearInterval(timer)
              await contents.loadURL('about:blank')
              await profile.clearStorageData()
              await profile.clearCache()
              app.quit()
            },
          },
          { role: 'quit' },
        ],
      },
      { role: 'editMenu' },
    ]),
  )
  win.on('closed', () => {
    clearInterval(timer)
    app.quit()
  })
  timer = setInterval(check, 1500)
  await openAlbum()
}
if (process.versions.electron && process.type === 'browser')
  main().catch(() => {
    console.error('Could not start the isolated album check.')
    process.exitCode = 1
  })
module.exports = { parseCount, collect, tracks, visibleRows, album }
