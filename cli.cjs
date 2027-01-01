#!/usr/bin/env node
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { Readable } = require('node:stream')
const { finished } = require('node:stream/promises')
const { createHash } = require('node:crypto')
const asar = require('@electron/asar')
const { candidates, compatible } = require('./app/paths.cjs')
const { signedApp } = require('./installer/mac.cjs')
// Everything app/boot.cjs needs. A test follows its requires, so none is missing.
const assets = [
  'app/boot.cjs',
  'app/mods.cjs',
  'app/charts.cjs',
  'app/streams.cjs',
  'app/paths.cjs',
  'app/appicon.cjs',
  'app/icon.cjs',
  'app/spicy.cjs',
  'app/wallet.py',
  'app/fieldmenu.cjs',
  'app/window.cjs',
  'app/verification.cjs',
  'app/exclusive.cjs',
  'app/alsa.cjs',
  'app/exclusive-preload.cjs',
  'app/update.cjs',
  'app/broadcast.cjs',
  'app/discord.cjs',
  'app/keys.cjs',
  'app/scrobble.cjs',
  'dist/version.json',
  'dist/spicy.cjs',
  'app/renderer.cjs',
  'app/providers.cjs',
  'providers.json',
  'app/configure.cjs',
  ...require('./app/renderer.cjs').assets,
]
const folders = [...new Set(assets.map((name) => path.posix.dirname(name)))].filter((name) => name !== '.')
// Files older versions installed, to clean up after them.
const retired = [
  ...['client', 'lyrics', 'modules', 'verse', 'deezer', 'cache'].map((name) => `src/${name}.js`),
  ...assets.filter((name) => name.startsWith('app/')).map((name) => path.basename(name)),
]
const read = (file) => fs.readFileSync(file, 'utf8')
const exists = fs.existsSync
// Avoid allocating an archive-sized buffer on every verification pass.
function hash(file) {
  const digest = createHash('sha256')
  const chunk = Buffer.allocUnsafe(256 * 1024)
  const fd = fs.openSync(file, 'r')
  try {
    for (;;) {
      const n = fs.readSync(fd, chunk)
      if (!n) return digest.digest('hex')
      digest.update(chunk.subarray(0, n))
    }
  } finally {
    fs.closeSync(fd)
  }
}
function check(ok, message) {
  if (!ok) throw Error(message)
}
function atomic(file, data) {
  const tmp = file + '.' + process.pid + '.tmp'
  fs.writeFileSync(tmp, data, { flag: 'wx' })
  try {
    fs.renameSync(tmp, file)
  } finally {
    if (exists(tmp)) fs.unlinkSync(tmp)
  }
}
function metadata(file) {
  asar.uncache(file)
  const pkg = JSON.parse(asar.extractFile(file, 'package.json'))
  check(
    compatible(pkg) && asar.statFile(file, path.join('build', 'main.js')).size && pkg.type !== 'module',
    'Unsupported Deezer entry point.',
  )
  return pkg
}
function linux(action, file, pkg, root, desktop, runtime) {
  const link = path.join(root, 'applications/deezer-desktop.desktop')
  const dir = path.join(root, 'verse-cli')
  const original = exists(link) ? read(link) : ''
  const legacy = /^X-Verse=true$/m.test(original)
  const managed = /^X-VerseCLI=true$/m.test(original)
  const saved = path.join(root, 'deezer-verse', 'disabled.desktop')
  function retire() {
    if (!managed) return
    const old = original.match(/^Exec="[^"]+" "([^"]+)" %U$/m)?.[1]
    if (
      !old ||
      path.dirname(old) !== dir ||
      !/^mod-[a-zA-Z0-9]{6}$/.test(path.basename(old)) ||
      !exists(old) ||
      fs.lstatSync(old).isSymbolicLink()
    )
      return
    for (const name of [...assets, ...retired, 'main.cjs', 'package.json']) {
      const dest = path.join(old, name)
      if (exists(dest) && fs.realpathSync(dest) === dest) fs.unlinkSync(dest)
    }
    for (const sub of [...folders, ''])
      try {
        fs.rmdirSync(path.join(old, sub))
      } catch {}
  }
  if (action === 'status')
    return legacy ? 'Active (original Linux mod)' : managed ? 'Active (CLI shortcut)' : 'Inactive'
  check(!exists(link) || managed || legacy, 'Custom Deezer shortcut preserved.')
  if (action === 'uninstall') {
    if (legacy) {
      check(!exists(saved), 'A saved shortcut already exists.')
      fs.renameSync(link, saved)
    } else if (managed) {
      fs.unlinkSync(link)
      retire()
      // App icons drawn by icon.cjs (Appearance → App icon).
      for (const size of fs.existsSync(path.join(root, 'icons/hicolor'))
        ? fs.readdirSync(path.join(root, 'icons/hicolor'))
        : []) {
        const apps = path.join(root, 'icons/hicolor', size, 'apps')
        for (const name of fs.existsSync(apps) ? fs.readdirSync(apps) : [])
          if (/^verseheart-\w+\.png$/.test(name)) fs.unlinkSync(path.join(apps, name))
      }
    }
    return 'Disabled. Deezer will start normally.'
  }
  if (legacy)
    return 'Original Linux mod active. Preserved your custom integrations. Uninstall first to switch editions.'
  if (!managed && exists(saved) && action !== 'update') {
    fs.renameSync(saved, link)
    return 'Restored original Linux mod.'
  }
  check(exists(desktop) && exists(runtime), 'Expected the system Deezer shortcut and matching Electron runtime.')
  for (const name of [runtime, dir]) check(!/["$%\x60\\\n\r]/.test(name), 'Unsupported desktop path.')
  const template = read(desktop)
  check(/^Exec=deezer-desktop( %U)?$/m.test(template), 'Unsupported Deezer shortcut.')
  fs.mkdirSync(path.dirname(link), { recursive: true })
  fs.mkdirSync(dir, { recursive: true })
  const stage = fs.mkdtempSync(path.join(dir, 'mod-'))
  for (const asset of assets) {
    const dest = path.join(stage, asset)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(path.join(__dirname, asset), dest)
  }
  fs.writeFileSync(
    path.join(stage, 'package.json'),
    JSON.stringify({ name: pkg.name, version: pkg.version, main: 'main.cjs' }),
  )
  fs.writeFileSync(
    path.join(stage, 'main.cjs'),
    [
      "try{require('./app/boot.cjs')}catch{console.warn('Verse unavailable')}",
      'const file=' + JSON.stringify(file),
      "require('electron').app.setAppPath(file)",
      "require(file+'/build/main.js')",
    ].join('\n'),
  )
  // Keep the app icon chosen in Verse. Otherwise use Deezer's icon by full
  // path: icon themes such as Papirus would swap in their own.
  const before = managed ? original : exists(saved) ? read(saved) : ''
  const chosen = before.match(/^Icon=(?:.*\/)?verseheart-\w+(?:\.png)?$/m)?.[0]
  const stock = '/usr/share/icons/hicolor/256x256/apps/deezer-desktop.png'
  let shortcut = template.replace(/^Exec=.*$/m, () => `Exec="${runtime}" "${stage}" %U`)
  if (chosen) shortcut = shortcut.replace(/^Icon=.*$/m, () => chosen)
  else if (exists(stock)) shortcut = shortcut.replace(/^Icon=deezer-desktop$/m, 'Icon=' + stock)
  atomic(link, shortcut.trimEnd() + '\nX-VerseCLI=true\n')
  retire()
  return 'Installed. Open Deezer normally.'
}
function entry(name, bytes, executable = false, unpacked = false) {
  return {
    path: name,
    type: 'file',
    unpacked,
    stat: { size: bytes.length, mode: executable ? 0o755 : 0o644 },
    streamGenerator: () => Readable.from([bytes]),
  }
}
/** Does this Windows program check its archive? All of Electron's can. Whether one does is
 *  among the switches its maker set, which follow a mark: their version, their number,
 *  then '1' for each that is on. Without the mark, being able to is enough. */
function isSealed(binary) {
  const mark = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX')
  const at = binary.indexOf(mark)
  if (at >= 0) {
    const [version, count, ...switches] = binary.subarray(at + mark.length, at + mark.length + 7)
    if (version === 1 && count > 4) return switches[4] !== 0x30
  }
  return ['ELECTRONASAR', 'ElectronAsarIntegrity'].some(
    (name) => binary.includes(name) || binary.includes(name, 'utf16le'),
  )
}
const marker = '/* Verse CLI */'
async function build(source, target) {
  const streams = []
  function visit(files, base = '') {
    for (const [name, info] of Object.entries(files)) {
      check(!/[\\/:\0]/.test(name) && name !== '.' && name !== '..', 'Unsupported archive path or link.')
      const rel = base + name
      check(rel !== 'verse-mod', 'Unexpected existing mod.')
      if (info.link) {
        check(
          !info.unpacked && !path.isAbsolute(info.link) && !info.link.split(/[\\/]/).includes('..'),
          'Unsupported link.',
        )
        streams.push({
          path: rel,
          type: 'link',
          unpacked: false,
          stat: { mode: 0o777 },
          symlink: path.relative(path.dirname(rel), info.link),
        })
      } else if (info.files) {
        streams.push({ path: rel, type: 'directory', unpacked: !!info.unpacked })
        visit(info.files, rel + '/')
      } else {
        let bytes = asar.extractFile(source, path.normalize(rel))
        if (rel === 'build/main.js') {
          check(!info.unpacked && !bytes.toString().startsWith(marker), 'Unsupported entry point.')
          bytes = Buffer.concat([
            Buffer.from(
              marker + "\ntry{require('../verse-mod/app/boot.cjs')}catch{console.warn('Verse unavailable')}\n;",
            ),
            bytes,
          ])
        }
        streams.push(entry(rel, bytes, info.executable, !!info.unpacked))
      }
    }
  }
  visit(asar.getRawHeader(source).header.files)
  for (const dir of ['verse-mod', ...folders.map((folder) => 'verse-mod/' + folder)])
    streams.push({ path: dir, type: 'directory', unpacked: false })
  for (const asset of assets) streams.push(entry('verse-mod/' + asset, fs.readFileSync(path.join(__dirname, asset))))
  await finished(await asar.createPackageFromStreams(target, streams))
  metadata(target)
  check(
    asar.extractFile(target, path.join('build', 'main.js')).toString().startsWith(marker),
    'Archive verification failed.',
  )
  for (const asset of assets)
    check(
      asar.extractFile(target, path.join('verse-mod', asset)).equals(fs.readFileSync(path.join(__dirname, asset))),
      'Incomplete mod.',
    )
}
async function archive(action, file) {
  const parent = path.dirname(file)
  const patched = asar.extractFile(file, path.join('build', 'main.js')).toString().startsWith(marker)
  if (!patched && action === 'status') return 'Unmodified'
  if (!patched && action === 'uninstall') return 'Already unmodified.'
  const digest = hash(file)
  const dir = path.join(parent, '.verse-backups')
  const manifest = path.join(dir, digest + '.json')
  if (action === 'status') return exists(manifest) ? 'Installed' : 'Unknown patched archive'
  const app = signedApp(parent)
  let original = digest
  let source = file
  if (patched) {
    check(exists(manifest), 'No matching backup. Restore Deezer from its installer.')
    original = JSON.parse(read(manifest)).original
    check(/^[a-f0-9]{64}$/.test(original), 'Invalid backup record.')
    source = path.join(dir, original + '.asar')
    check(hash(source) === original, 'Backup mismatch. No changes made.')
  }
  if (action !== 'uninstall') {
    if (!patched) app?.verify()
    const plist = path.join(parent, '../Info.plist')
    check(
      app || !exists(plist) || !read(plist).includes('ElectronAsarIntegrity'),
      'Sealed application. No changes made.',
    )
    if (process.platform === 'win32') {
      for (const name of fs.readdirSync(path.dirname(parent)).filter((n) => /deezer.*\.exe$/i.test(n))) {
        const binary = fs.readFileSync(path.join(parent, '..', name))
        check(!isSealed(binary), 'Sealed application. No changes made.')
      }
    }
  }
  const temp = fs.mkdtempSync(path.join(parent, '.verse-stage-'))
  const target = path.join(temp, 'app.asar')
  try {
    if (action === 'uninstall') fs.copyFileSync(source, target)
    else {
      fs.mkdirSync(dir, { recursive: true })
      const backup = path.join(dir, original + '.asar')
      if (!exists(backup)) fs.copyFileSync(source, backup, fs.constants.COPYFILE_EXCL)
      if (!patched) app?.save()
      if (!patched) check(hash(backup) === original, 'Backup verification failed.')
      if (patched) {
        source = path.join(temp, 'original.asar')
        fs.copyFileSync(backup, source)
        check(hash(source) === original, 'Staged backup mismatch.')
        if (exists(file + '.unpacked')) fs.cpSync(file + '.unpacked', source + '.unpacked', { recursive: true })
      }
      await build(source, target)
      atomic(path.join(dir, hash(target) + '.json'), JSON.stringify({ original }))
    }
    check(hash(file) === digest, 'Deezer changed during installation. Retry.')
    fs.chmodSync(target, fs.statSync(file).mode & 0o777)
    if (action === 'uninstall') app?.restore()
    fs.renameSync(target, file)
    asar.uncache(file)
  } catch (error) {
    if (!patched) app?.clean()
    throw error
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
  if (app && action === 'uninstall') app.clean()
  else if (app) {
    try {
      app.sign(createHash('sha256').update(asar.getRawHeader(file).headerString).digest('hex'))
    } catch (error) {
      await archive('uninstall', file)
      throw error
    }
  }
  return action === 'uninstall' ? 'Restored original Deezer archive.' : 'Installed. Open Deezer normally.'
}
async function main([action, flag, arg, ...extra]) {
  if (!action || ['help', '--help', '-h'].includes(action))
    return 'verse install|status|update|repair|uninstall [--archive /path/to/app.asar]'
  check(
    ['install', 'status', 'update', 'repair', 'uninstall'].includes(action) &&
      (!flag || (flag === '--archive' && arg && !extra.length)),
    'Run verse --help for usage.',
  )
  const file = arg ? path.resolve(arg) : candidates(process.platform, os.homedir(), process.env).find(exists)
  check(
    file && path.basename(file) === 'app.asar' && fs.lstatSync(file).isFile(),
    'Deezer not found. Specify --archive /path/to/app.asar.',
  )
  const pkg = metadata(file)
  if (process.platform === 'linux' && file === '/usr/share/deezer/app.asar') {
    const command = read('/usr/bin/deezer-desktop').match(/^exec (electron\d*) \/usr\/share\/deezer\/app\.asar /m)
    check(command, 'Unknown Deezer system launcher.')
    return linux(
      action,
      file,
      pkg,
      process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'),
      '/usr/share/applications/deezer-desktop.desktop',
      '/usr/bin/' + command[1],
    )
  }
  return archive(action, file)
}
// What to do when the system does not let Verse change Deezer's files.
const refused = {
  win32: 'Quit Deezer completely, also from the tray, and try again.',
  darwin:
    'Quit Deezer, allow your terminal under System Settings > Privacy & Security > App Management, and try again.',
  other: 'You are not allowed to change these files. Check who owns the Deezer folder.',
}
if (require.main === module)
  main(process.argv.slice(2))
    .then(console.log)
    .catch((e) => {
      console.error('Verse:', e.message)
      if (['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) console.error(refused[process.platform] || refused.other)
      process.exitCode = 1
    })
module.exports = { main, linux, assets, isSealed }
