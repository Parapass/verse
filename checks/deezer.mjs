// Opens the real Deezer for the checks, and waits for Verse in it.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export const wait = (ms) => new Promise((done) => setTimeout(done, ms))

/** Asks one page of Deezer something over its debugging port. */
async function ask(page, method, params) {
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  const answer = await new Promise((done) => {
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method, params }))
    socket.onmessage = ({ data }) => done(JSON.parse(data).result?.result?.value)
    socket.onerror = () => done()
    setTimeout(done, 3000)
  })
  socket.close()
  return answer
}

const pages = () =>
  fetch('http://127.0.0.1:9333/json').then(
    (response) => response.json(),
    () => [],
  )
/** Is any Deezer with the arguments below open? */
export const isOpen = async () => (await pages()).length > 0

/** The arguments that give Deezer an empty profile in `root`, and the port. */
export const emptyProfile = (root) => [
  '--remote-debugging-port=9333',
  '--user-data-dir=' + fs.mkdtempSync(path.join(root, 'profile-')),
]

/** Waits for Verse on deezer.com. `stopped` tells whether Deezer has ended. */
export async function verseLoads(stopped = () => false) {
  let last = 'none'
  let moved = false
  for (let i = 0; i < 45; i++) {
    await wait(1000)
    assert.ok(!stopped(), 'Deezer stopped')
    for (const page of (await pages()).filter(
      ({ type, webSocketDebuggerUrl }) => !/iframe|worker/.test(type) && webSocketDebuggerUrl,
    )) {
      last = page.url
      // Signed out, Deezer shows a login page of its own, without Verse.
      if (!moved && page.url.includes('/build/login.html')) {
        moved = true
        await ask(page, 'Page.navigate', { url: 'https://www.deezer.com/' })
      }
      const expression = "location.origin === 'https://www.deezer.com' && typeof window.verseAppIcon === 'function'"
      if (await ask(page, 'Runtime.evaluate', { expression })) return console.log('Verse is on', page.url)
    }
  }
  assert.fail('Verse did not load. Last page: ' + last)
}

/** Starts Deezer and gives its process. */
export function start(binary, args) {
  const deezer = spawn(binary, args, { stdio: 'inherit' })
  return { deezer, stopped: () => (deezer.exitCode ?? deezer.signalCode) !== null }
}
