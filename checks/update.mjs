// Updates Verse in a copy of the real Deezer as the Update button does, to this build as
// if it were a later version, and waits for Deezer to open again by itself. Takes
// Deezer.app, or on Windows and Linux the folder with Deezer's program, and then what else
// to start it with. Needs the internet.
//   npm pack && node checks/update.mjs /Volumes/Deezer/Deezer.app
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import asar from '@electron/asar'
import { emptyProfile, isOpen, start, verseLoads, wait } from './deezer.mjs'

const LATER = '99.0.0'
const mac = process.platform === 'darwin'
const windows = process.platform === 'win32'
const { name, version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'verse-update-'))
process.env.LOCALAPPDATA = process.env.XDG_DATA_HOME = path.join(root, 'data')
const { default: update } = await import('../app/update.cjs')

const app = path.join(root, mac ? 'Deezer.app' : 'Deezer')
const archive = path.join(app, mac ? 'Contents/Resources' : 'resources', 'app.asar')
const binary = path.join(app, mac ? 'Contents/MacOS/Deezer' : windows ? 'Deezer.exe' : 'deezer-desktop')
const versionIn = () => {
  asar.uncacheAll()
  return JSON.parse(asar.extractFile(archive, path.join('verse-mod', 'dist', 'version.json'))).version
}

/** This build as a later release, and its checksum. */
function laterRelease() {
  const tar = windows ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar'
  execFileSync(tar, ['-xzf', path.resolve(`${name}-${version}.tgz`)], { cwd: root })
  for (const file of ['package.json', 'dist/version.json']) {
    const place = path.join(root, 'package', file)
    const data = JSON.parse(fs.readFileSync(place, 'utf8'))
    fs.writeFileSync(place, JSON.stringify({ ...data, version: LATER }))
  }
  execFileSync(tar, ['-czf', 'later.tgz', 'package'], { cwd: root })
  const bytes = fs.readFileSync(path.join(root, 'later.tgz'))
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') }
}

/** Ends the Deezer that apply.cjs opened, which is not a child of this. */
function endDeezer() {
  try {
    if (windows) execFileSync('taskkill', ['/F', '/T', '/IM', 'Deezer.exe'], { stdio: 'ignore' })
    else execFileSync('pkill', ['-f', root], { stdio: 'ignore' })
  } catch {}
}

try {
  if (mac) execFileSync('ditto', [process.argv[2], app])
  else fs.cpSync(process.argv[2], app, { recursive: true })
  console.log(execFileSync(process.execPath, ['cli.cjs', 'install', '--archive', archive], { encoding: 'utf8' }).trim())
  assert.equal(versionIn(), version)

  const { bytes, sha256 } = laterRelease()
  const args = [...emptyProfile(root), ...process.argv.slice(3)]
  const { deezer, stopped } = start(binary, args)
  await verseLoads(stopped)

  const dir = update.installerDir()
  const note = path.join(dir, 'update.json')
  const made = await update.download({ version: LATER, sha256 }, dir, async () => new Response(bytes))
  await update.apply(made, { pid: deezer.pid, execPath: binary, note, archive, args }, binary)
  await wait(1500)
  assert.equal(versionIn(), version, 'It has to wait for Deezer to close')
  deezer.kill()
  for (let i = 0; !stopped() && i < 50; i++) await wait(200)
  assert.ok(stopped(), 'Deezer did not close')

  for (let i = 0; !(await isOpen()) && !fs.existsSync(note) && i < 60; i++) await wait(1000)
  assert.ok(!fs.existsSync(note), fs.existsSync(note) && fs.readFileSync(note, 'utf8'))
  await verseLoads()
  assert.equal(versionIn(), LATER)
  assert.deepEqual(fs.readdirSync(dir), ['package'])
  if (mac) execFileSync('codesign', ['--verify', app])
  console.log('ok updated, and Deezer opened again')
} finally {
  endDeezer()
  await wait(2000)
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
}
