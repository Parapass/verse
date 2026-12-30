import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const file = path.resolve('app/icon.cjs')

// Only Linux has these launchers.
const skip = process.platform !== 'linux'

test('app icon: the launcher follows the colour, also from the original', { skip }, (t) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'verse-icon-'))
  t.after(() => fs.rmSync(data, { recursive: true }))
  const link = path.join(data, 'applications/deezer-desktop.desktop')
  fs.mkdirSync(path.dirname(link))
  // No PATH: nothing tells the real desktop.
  const env = { XDG_DATA_HOME: data, PATH: '' }
  const node = (...args) => spawnSync(process.execPath, args, { env, encoding: 'utf8' })
  const state = () => {
    const icon = fs.readFileSync(link, 'utf8').match(/^Icon=(.*)$/m)[1]
    const { stdout } = node('-p', `const i=require(${JSON.stringify(file)}); i.current()+' '+i.trayIcon(i.current())`)
    return [icon, stdout.trim()]
  }
  const drawn = (color, size) => path.join(data, `icons/hicolor/${size}x${size}/apps/verseheart-${color}.png`)
  const stock = '/usr/share/icons/hicolor/256x256/apps/deezer-desktop.png'

  // By name, as before.
  fs.writeFileSync(link, 'Icon=verseheart-green\nX-VerseCLI=true\n')
  assert.match(state()[1], /^Green /)
  node(file, 'Original')
  assert.deepEqual(state(), [stock, 'Original null'])
  node(file, 'AppleMusic')
  // A full path, which a running desktop finds in folders that are new, too.
  assert.deepEqual(state(), [drawn('applemusic', 256), 'AppleMusic ' + drawn('applemusic', 48)])
  assert.ok(fs.existsSync(state()[0]))
  node(file, 'Original')
  assert.deepEqual(state(), [stock, 'Original null'])
  assert.ok(!fs.existsSync(drawn('applemusic', 256)))
})
