// Runs install.sh, or install.ps1 on Windows, on a made-up Deezer, with this
// computer's Node.js and with the one the script downloads. Needs the internet.
//   npm pack && node checks/install.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { finished } from 'node:stream/promises'
import asar from '@electron/asar'

const { name, version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const windows = process.platform === 'win32'

for (const own of ['', '1']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'verse install '))
  const src = path.join(root, 'src')
  const file = path.join(root, 'app.asar')
  fs.mkdirSync(path.join(src, 'build'), { recursive: true })
  fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ name: 'deezer-desktop', main: 'build/main.js' }))
  fs.writeFileSync(path.join(src, 'build', 'main.js'), '// Deezer')
  // A copy, as asar still has the file it made open, and Windows keeps such files.
  // It may still be written when this resolves.
  await finished(await asar.createPackage(src, path.join(root, 'made.asar')))
  fs.copyFileSync(path.join(root, 'made.asar'), file)
  const before = fs.readFileSync(file)

  const data = path.join(root, 'data')
  const env = {
    ...process.env,
    XDG_DATA_HOME: data,
    LOCALAPPDATA: data,
    VERSE_OWN_NODE: own,
    VERSE_PACKAGE: path.resolve(`${name}-${version}.tgz`),
  }
  const run = (action) => {
    const args = [action, '--archive', file]
    const [command, first] = windows
      ? ['powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'install.ps1']]
      : ['sh', ['install.sh']]
    const { status, stdout, stderr } = spawnSync(command, [...first, ...args], { env, encoding: 'utf8' })
    assert.equal(status, 0, stdout + stderr)
    assert.equal(stderr, '')
    return stdout
  }
  const files = () => fs.readdirSync(path.join(data, 'verse-installer')).sort()

  assert.match(run('install'), /Installed\. Open Deezer normally\./)
  assert.equal(files().length, own ? 2 : 1, String(files()))
  assert.match(run('status'), /Installed/)
  assert.match(run('install'), /Installed/)
  assert.match(run('uninstall'), /Restored/)
  assert.deepEqual(fs.readFileSync(file), before)
  assert.ok(!fs.existsSync(path.join(data, 'verse-installer')))
  fs.rmSync(root, { recursive: true, force: true })
  console.log('ok', own ? 'with its own Node.js' : 'with this Node.js')
}
