// On a Mac: installs Verse in a copy of the real Deezer, opens it, and
// uninstalls. Takes the path of an untouched Deezer.app.
//   npm run build && node checks/mac.mjs /Volumes/Deezer/Deezer.app
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'verse mac '))
const app = path.join(root, 'Deezer.app')
const run = (command, ...args) => {
  const { status, stdout, stderr } = spawnSync(command, args, { encoding: 'utf8' })
  return { ok: status === 0, text: (stdout + stderr).trim() }
}
const must = (...args) => {
  const { ok, text } = run(...args)
  assert.ok(ok, args.join(' ') + '\n' + text)
  return text
}
const verse = (action) =>
  console.log(must(process.execPath, 'cli.cjs', action, '--archive', path.join(app, 'Contents/Resources/app.asar')))
const rule = () => must('codesign', '--display', '-r-', app).match(/designated => (.+)/)[1]
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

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

/** Opens Deezer with an empty profile and waits for Verse on deezer.com. */
async function open() {
  const profile = fs.mkdtempSync(path.join(root, 'profile-'))
  const deezer = spawn(
    path.join(app, 'Contents/MacOS/Deezer'),
    ['--remote-debugging-port=9333', '--user-data-dir=' + profile],
    { stdio: 'inherit' },
  )
  let last = 'none'
  let moved = false
  try {
    for (let i = 0; i < 45; i++) {
      await wait(1000)
      assert.equal(deezer.exitCode ?? deezer.signalCode, null, 'Deezer stopped')
      const pages = await fetch('http://127.0.0.1:9333/json').then(
        (r) => r.json(),
        () => [],
      )
      for (const page of pages.filter(({ type }) => type === 'page')) {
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
  } finally {
    deezer.kill()
    await wait(3000)
  }
}

try {
  must('ditto', process.argv[2], app)
  must('codesign', '--verify', '--deep', '--strict', app)
  const original = rule()
  must('xattr', '-w', 'com.apple.quarantine', '0081;00000000;Safari;', app)

  verse('install')
  assert.match(must('codesign', '--display', '--verbose', app), /Signature=adhoc/)
  assert.equal(rule(), original, 'Deezer would refuse its own updates')
  assert.ok(!run('xattr', '-p', 'com.apple.quarantine', app).ok)
  await open()

  verse('update')
  await open()

  verse('uninstall')
  must('codesign', '--verify', '--deep', '--strict', app)
  must('codesign', '--verify', '-R=' + original, app)
  must('diff', '-r', process.argv[2], app)

  // Copies that are not as Deezer made them are left alone, and it says why.
  const refused = () =>
    run(process.execPath, 'cli.cjs', 'install', '--archive', path.join(app, 'Contents/Resources/app.asar'))
  must('codesign', '--force', '--sign', '-', app)
  assert.match(refused().text, /re-signed by something else/)
  fs.writeFileSync(path.join(app, 'Contents/Resources/extra'), '')
  assert.match(refused().text, /signature is damaged/)
  console.log('ok refused')
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}
