// The album check in an ordinary Chromium with its own persistent profile.
// Run with Node. The browser is controlled over a private pipe, so no
// debugging port is open. Reads visible album text only, like spotify-album.cjs.
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { visibleRows, collect, tracks, album } = require('./spotify-album.cjs')

const profile = path.join(
  process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'),
  'Verse',
  'spotify-browser-test',
)
fs.mkdirSync(profile, { recursive: true, mode: 0o700 })
const started = Date.now()
const browser = spawn(
  process.env.VERSE_TEST_BROWSER || 'chromium',
  [
    '--user-data-dir=' + profile,
    '--remote-debugging-pipe',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1600,1000',
    // With --app the page runs in its own window, like an installed web app.
    (process.argv.includes('--app') ? '--app=' : '') + 'https://open.spotify.com' + album,
  ],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
)
browser.on('error', () => console.error('Could not start the browser.'))

let last = 0
let buffer = ''
const waiting = new Map()
function send(method, params = {}, sessionId) {
  const id = ++last
  browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0')
  return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }))
}
browser.stdio[4].setEncoding('utf8').on('data', (chunk) => {
  const messages = (buffer + chunk).split('\0')
  buffer = messages.pop()
  for (const message of messages) {
    const { id, result, error } = JSON.parse(message)
    if (error) waiting.get(id)?.reject(Error(error.message))
    else waiting.get(id)?.resolve(result)
    waiting.delete(id)
  }
})

const counts = new Map()
const sessions = new Map()
const code = '(' + visibleRows + ')(' + JSON.stringify(album) + ',' + JSON.stringify(tracks) + ')'
let previous = ''
let busy = false
const timer = setInterval(async () => {
  if (busy) return
  busy = true
  try {
    const { targetInfos } = await send('Target.getTargets')
    const page = targetInfos.find((t) => t.type === 'page' && t.url.startsWith('https://open.spotify.com' + album))
    if (!page) return
    if (!sessions.has(page.targetId)) {
      const { sessionId } = await send('Target.attachToTarget', { targetId: page.targetId, flatten: true })
      sessions.set(page.targetId, sessionId)
    }
    const { result } = await send(
      'Runtime.evaluate',
      { expression: code, returnByValue: true },
      sessions.get(page.targetId),
    )
    const snapshot = result.value
    if (!snapshot) return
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
    if (state !== previous) console.log(((Date.now() - started) / 1000).toFixed(1) + 's', state)
    previous = state
  } catch {
    sessions.clear()
  } finally {
    busy = false
  }
}, 1000)
browser.on('exit', () => {
  clearInterval(timer)
  console.log('Browser closed')
})
