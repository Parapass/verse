// On a Mac: installs Verse in a copy of the real Deezer, opens it, and
// uninstalls. Takes the path of an untouched Deezer.app.
//   npm run build && node checks/mac.mjs /Volumes/Deezer/Deezer.app
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { emptyProfile, start, verseLoads, wait } from './deezer.mjs'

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

/** Opens Deezer with an empty profile and waits for Verse on deezer.com. */
async function open() {
  const { deezer, stopped } = start(path.join(app, 'Contents/MacOS/Deezer'), emptyProfile(root))
  try {
    await verseLoads(stopped)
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
