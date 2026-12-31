// The Update button. Asks GitHub for the latest release, and when that is newer than
// this one the page shows the button (src/update.js). Pressing it downloads the release,
// closes Deezer and leaves the rest to the release's own installer/apply.cjs.
const { execFile, spawn } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const REPO = 'Parapass/verse'
const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`
const CHECK_EVERY = 6 * 3600000
const LOOK_EVERY = 3000
/** Many times what a release is. */
const MOST = 30 * 1024 * 1024
const BY_HAND = 'Run the install line from github.com/Parapass/verse instead.'

/** An error to show as it is. */
const problem = (message) => Object.assign(Error(message), { shown: true })

const parts = (version) => /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number)
/** Is version `a` higher than `b`? */
function isNewer(a, b) {
  const [left, right] = [parts(a), parts(b)]
  if (!left || !right) return false
  const i = left.findIndex((part, at) => part !== right[at])
  return i >= 0 && left[i] > right[i]
}

/** The latest release as { version, name, url, sha256 }, or null when it can't be used. */
async function latest(fetcher = fetch) {
  const response = await fetcher(LATEST, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Verse' },
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw Error('HTTP ' + response.status)
  const { tag_name: tag, draft, prerelease, assets } = await response.json()
  const version = String(tag).replace(/^v/, '')
  if (draft || prerelease || !parts(version)) return null
  const name = `verse-deezer-cli-${version}.tgz`
  const digest = assets?.find((asset) => asset.name === name)?.digest
  const sha256 = /^sha256:([a-f0-9]{64})$/.exec(digest)?.[1]
  return sha256
    ? { version, name, url: `https://github.com/${REPO}/releases/download/v${version}/${name}`, sha256 }
    : null
}

/** Where install.sh and install.ps1 keep what they download. */
function installerDir(env = process.env, platform = process.platform) {
  const data =
    platform === 'win32'
      ? env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
      : env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share')
  return path.join(data, 'verse-installer')
}

/** Download a release into a folder of its own in `dir`, and give its package's path. */
async function download({ version, url, sha256 }, dir, fetcher = fetch) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(120000) })
  if (!response.ok || Number(response.headers.get('content-length')) > MOST) throw Error('HTTP ' + response.status)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
    throw problem('The download was damaged. Try again.')
  }

  fs.mkdirSync(dir, { recursive: true })
  // What earlier updates that did not finish have left.
  for (const name of fs.readdirSync(dir).filter((each) => /^update-\w{6}$/.test(each))) {
    fs.rmSync(path.join(dir, name), { recursive: true, force: true })
  }
  const folder = fs.mkdtempSync(path.join(dir, 'update-'))
  const file = path.join(folder, 'verse.tgz')
  fs.writeFileSync(file, bytes)
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar'
  await new Promise((resolve, reject) => {
    execFile(tar, ['-xzf', file, '-C', folder], { windowsHide: true }, (error) => (error ? reject(error) : resolve()))
  })
  const made = path.join(folder, 'package')
  if (JSON.parse(fs.readFileSync(path.join(made, 'package.json'), 'utf8')).version !== version) {
    throw Error('Not version ' + version)
  }
  fs.accessSync(path.join(made, 'installer', 'apply.cjs'))
  return made
}

/** How this Verse was installed: { archive } inside Deezer's own archive, { shortcut } as
 *  the folder a shortcut starts, or null when it was not. */
function installed(folder = path.join(__dirname, '..'), env = process.env) {
  const outer = path.dirname(folder)
  if (path.basename(outer) === 'app.asar') return { archive: outer }
  if (!/^mod-\w{6}$/.test(path.basename(folder)) || path.basename(outer) !== 'verse-cli') return null
  const data = env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share')
  return { shortcut: path.join(data, 'applications/deezer-desktop.desktop') }
}

/** Run a package's apply.cjs, which waits for Deezer to close. `execPath` is Deezer's
 *  Electron, here as Node.js: it must not take archives for folders. */
function apply(made, options, execPath = process.execPath) {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', ELECTRON_NO_ASAR: '1' }
  const script = path.join(made, 'installer', 'apply.cjs')
  const child = spawn(execPath, [script, JSON.stringify(options)], {
    env,
    cwd: installerDir(),
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  })
  child.unref()
  return new Promise((resolve, reject) => child.once('spawn', resolve).once('error', reject))
}

const version = () => JSON.parse(fs.readFileSync(path.join(__dirname, '../dist/version.json'), 'utf8')).version

/** What the last update has to say, once. */
function takeNote(file) {
  try {
    const { problem: text } = JSON.parse(fs.readFileSync(file, 'utf8'))
    fs.unlinkSync(file)
    return String(text || '')
  } catch {
    return ''
  }
}

/** The release to update to, and when that was looked up. Kept while Deezer runs. */
let release = null
let checked = 0

/** `run` runs code in the page. */
function attach({ app, contents, run }) {
  const from = installed()
  if (!from) return () => {}
  const dir = installerDir()
  const note = path.join(dir, 'update.json')
  const tell = (text) => run(`window.verseUpdateFailed?.(${JSON.stringify(text)})`)
  let busy = false

  async function update() {
    if (from.archive) {
      try {
        fs.accessSync(path.dirname(from.archive), fs.constants.W_OK)
      } catch {
        throw problem('Deezer may not change its own files here. ' + BY_HAND)
      }
    }
    const made = await download(release, dir)
    await apply(made, { pid: process.pid, execPath: process.execPath, note, ...from })
    contents.session.flushStorageData()
    app.quit()
    // Should something keep it open.
    setTimeout(() => app.exit(0), 5000)
  }

  async function look() {
    if (Date.now() - checked > CHECK_EVERY) {
      checked = Date.now()
      const found = await latest().catch(() => null)
      if (found) release = isNewer(found.version, version()) ? found : null
    }
    const text = takeNote(note)
    if (text) await tell(text)
    if (!(await run(`window.verseUpdate?.(${!!release})`)) || !release) return false
    try {
      await update()
      return true
    } catch (error) {
      await tell(error.shown ? error.message : 'Could not update Verse. Check your connection, then try again.')
    }
  }

  const timer = setInterval(async () => {
    if (busy || contents.isDestroyed()) return
    busy = true
    // Once it is on its way out, the button is not to work again.
    if (!(await look().catch(() => false))) busy = false
  }, LOOK_EVERY)
  return () => clearInterval(timer)
}

module.exports = { apply, attach, download, installed, installerDir, isNewer, latest, takeNote }
