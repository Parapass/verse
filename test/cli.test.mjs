import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import asar from '@electron/asar'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import renderer from '../app/renderer.cjs'
import cli from '../cli.cjs'

test('everything the installed mod loads is installed', () => {
  const seen = new Set()
  const follow = (file) => {
    if (seen.has(file)) return
    seen.add(file)
    for (const [, name] of fs.readFileSync(file, 'utf8').matchAll(/require\('(\.[^']+)'\)/g))
      follow(path.posix.join(path.posix.dirname(file), name))
  }
  follow('app/boot.cjs')
  assert.deepEqual(
    [...seen, ...renderer.assets].filter((file) => !cli.assets.includes(file)),
    [],
  )
})

test('the install scripts get this version, and the same Node.js', () => {
  const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
  const sh = fs.readFileSync('install.sh', 'utf8')
  const ps = fs.readFileSync('install.ps1', 'utf8')
  assert.equal(sh.match(/^VERSION=(.+)$/m)[1], version)
  assert.equal(ps.match(/\$Version = '(.+)'/)[1], version)
  assert.equal(sh.match(/^NODE=(.+)$/m)[1], ps.match(/\$NodeVersion = '(.+)'/)[1])
})

test('a Windows program is left alone only if it checks its archive', () => {
  const program = (switches) =>
    Buffer.concat([
      Buffer.from('ElectronAsarIntegrity dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'),
      Buffer.from(switches, 'latin1'),
    ])
  assert.equal(cli.isSealed(program('\x01\x08' + '10110001')), false, 'as Deezer 8.0.10')
  assert.equal(cli.isSealed(program('\x01\x08' + '10111001')), true)
  // Switches of a kind that isn't known, or none.
  assert.equal(cli.isSealed(program('\x02\x08' + '10110001')), true)
  assert.equal(cli.isSealed(program('\x01\x03' + '101')), true)
  assert.equal(cli.isSealed(Buffer.from('ELECTRONASAR', 'utf16le')), true)
  assert.equal(cli.isSealed(Buffer.from('anything else')), false)
})

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'verse cli '))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

test('install, update, repair after upstream replacement, byte-exact uninstall', async (t) => {
  const root = workspace(t)
  const src = path.join(root, 'src')
  const file = path.join(root, 'app.asar')
  const run = (what) => cli.main([what, '--archive', file])

  fs.mkdirSync(path.join(src, 'build'), { recursive: true })
  fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ name: 'deezer-desktop', main: 'build/main.js' }))
  fs.writeFileSync(path.join(src, 'native.node'), 'fixture')
  fs.writeFileSync(path.join(src, 'large.bin'), Buffer.alloc(524301, 17))

  for (const version of ['one', 'two']) {
    fs.writeFileSync(path.join(src, 'build', 'main.js'), '// ' + version)
    await asar.createPackageWithOptions(src, file, { unpack: '*.node' })

    const before = fs.readFileSync(file)
    await run(version === 'one' ? 'install' : 'repair')
    assert.equal(await run('status'), 'Installed')

    const backup = createHash('sha256').update(before).digest('hex') + '.asar'
    assert.deepEqual(fs.readFileSync(path.join(root, '.verse-backups', backup)), before)

    await run('update')
    assert.equal(asar.extractFile(file, 'native.node').toString(), 'fixture')
    assert.equal(asar.extractFile(file, 'build/main.js').toString().split('Verse CLI').length, 2)
    assert.ok(asar.extractFile(file, path.join('verse-mod/app/boot.cjs')).length)
    for (const name of renderer.assets) {
      assert.deepEqual(asar.extractFile(file, path.join('verse-mod', name)), fs.readFileSync(name))
    }

    if (version === 'two') {
      await run('uninstall')
      assert.deepEqual(fs.readFileSync(file), before)
    }
  }
})

// With a stand-in for macOS's codesign. checks/mac.mjs does this with the real
// one, on the real Deezer.
test(
  'a signed Mac app is signed again, and gets its own signature back',
  { skip: process.platform === 'win32' },
  async (t) => {
    const root = workspace(t)
    const contents = path.join(root, 'Deezer.app/Contents')
    const file = path.join(contents, 'Resources/app.asar')
    const src = path.join(root, 'src')
    const bin = path.join(root, 'bin')
    const log = path.join(root, 'log')
    const run = (what) => cli.main([what, '--archive', file])
    const write = (name, data, mode) => {
      fs.mkdirSync(path.dirname(name), { recursive: true })
      fs.writeFileSync(name, data, { mode })
    }
    const files = () =>
      Object.fromEntries(
        fs
          .readdirSync(contents, { recursive: true })
          .filter((name) => fs.statSync(path.join(contents, name)).isFile())
          .map((name) => [name, fs.readFileSync(path.join(contents, name), 'base64')]),
      )

    write(path.join(src, 'package.json'), JSON.stringify({ name: 'deezer-desktop', main: 'build/main.js' }))
    write(path.join(src, 'build/main.js'), '// Deezer')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    await asar.createPackage(src, file)
    const plist = (hash) =>
      `<key>CFBundleExecutable</key> <string>Deezer</string> <key>ElectronAsarIntegrity</key> <dict><string>SHA256</string> <string>${hash}</string></dict>`
    write(path.join(contents, 'Info.plist'), plist('0'.repeat(64)))
    write(path.join(contents, '_CodeSignature/CodeResources'), 'Deezer')
    write(path.join(contents, 'MacOS/Deezer'), 'Deezer', 0o755)
    write(
      path.join(bin, 'codesign'),
      `#!/bin/sh
echo "$@" >> '${log}'
for app; do :; done
case "$1" in
  --verify) [ ! -e '${root}/damaged' ] && case "$2" in -R=*) [ ! -e '${root}/resigned' ] ;; esac ;;
  --display) echo 'designated => anchor apple' ;;
  --force) [ ! -e '${root}/fails' ] && echo Verse | tee "$app/Contents/MacOS/Deezer" > "$app/Contents/_CodeSignature/CodeResources" ;;
esac`,
      0o755,
    )
    write(path.join(bin, 'xattr'), '#!/bin/sh\n', 0o755)
    const before = files()
    const PATH = process.env.PATH
    t.after(() => (process.env.PATH = PATH))
    process.env.PATH = bin + ':' + PATH

    write(path.join(root, 'damaged'), '')
    await assert.rejects(run('install'), /Reinstall Deezer first/)
    assert.deepEqual(files(), before)
    fs.unlinkSync(path.join(root, 'damaged'))

    write(path.join(root, 'resigned'), '')
    await assert.rejects(run('install'), /re-signed by something else/)
    assert.deepEqual(files(), before)
    fs.unlinkSync(path.join(root, 'resigned'))

    write(path.join(root, 'fails'), '')
    await assert.rejects(run('install'), /could not sign/)
    assert.deepEqual(files(), before)
    fs.unlinkSync(path.join(root, 'fails'))

    for (const action of ['install', 'update']) {
      await run(action)
      assert.equal(await run('status'), 'Installed')
      const header = createHash('sha256').update(asar.getRawHeader(file).headerString).digest('hex')
      assert.equal(fs.readFileSync(path.join(contents, 'Info.plist'), 'utf8'), plist(header))
      assert.equal(fs.readFileSync(path.join(contents, 'MacOS/Deezer'), 'utf8'), 'Verse\n')
      assert.match(fs.readFileSync(log, 'utf8'), /--force --sign - -r=designated => anchor apple .*Deezer\.app\n$/)
    }

    await run('uninstall')
    assert.deepEqual(files(), before)
    assert.equal(fs.statSync(path.join(contents, 'MacOS/Deezer')).mode & 0o777, 0o755)
  },
)

test(
  'Linux retains normal shortcut, refuses unrelated overrides and preserves legacy',
  { skip: process.platform !== 'linux' },
  (t) => {
    const root = workspace(t)
    const desktop = path.join(root, 'deezer.desktop')
    const link = path.join(root, 'applications/deezer-desktop.desktop')
    fs.writeFileSync(desktop, '[Desktop Entry]\nName=Deezer\nExec=deezer-desktop %U\n')
    const run = (cmd) =>
      cli.linux(
        cmd,
        '/usr/share/deezer/app.asar',
        { name: 'deezer-desktop', version: '1.0.0' },
        root,
        desktop,
        process.execPath,
      )

    run('install')
    const dir = path.join(root, 'verse-cli')
    const staged = path.join(dir, fs.readdirSync(dir)[0], 'app/renderer.cjs')
    assert.equal(createRequire(import.meta.url)(staged)(), renderer())
    assert.match(fs.readFileSync(link, 'utf8'), /Name=Deezer/)

    run('update')
    run('uninstall')
    assert.ok(!fs.existsSync(link))

    // Someone else's shortcut.
    fs.writeFileSync(link, 'custom')
    assert.throws(() => run('install'))

    // The original Linux mod's.
    fs.mkdirSync(path.join(root, 'deezer-verse'))
    fs.writeFileSync(link, 'X-Verse=true\n')
    run('install')
    run('uninstall')
    run('install')
    assert.equal(fs.readFileSync(link, 'utf8'), 'X-Verse=true\n')

    // Switching from it keeps the app icon chosen in Verse.
    fs.writeFileSync(link, 'X-Verse=true\nIcon=verseheart-green\n')
    fs.writeFileSync(desktop, '[Desktop Entry]\nName=Deezer\nExec=deezer-desktop %U\nIcon=deezer-desktop\n')
    run('uninstall')
    run('update')
    assert.match(fs.readFileSync(link, 'utf8'), /^Icon=verseheart-green$/m)
    assert.match(fs.readFileSync(link, 'utf8'), /^X-VerseCLI=true$/m)

    // Also by its path, as Verse writes it now.
    const byPath = `Icon=${path.join(root, 'icons/hicolor/256x256/apps/verseheart-red.png')}`
    fs.writeFileSync(link, fs.readFileSync(link, 'utf8').replace(/^Icon=.*$/m, byPath))
    run('update')
    assert.ok(fs.readFileSync(link, 'utf8').split('\n').includes(byPath))
  },
)
