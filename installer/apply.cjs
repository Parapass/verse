// The second half of the Update button (app/update.cjs), run from the new release after
// the old one has downloaded it: waits for Deezer to close, installs, and opens it again.
// Deezer's own Electron runs this as Node.js, so nobody needs to have that.
// Older versions call this. Keep what they pass:
//   { pid, execPath, note, archive | shortcut, args }
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { main } = require('../cli.cjs')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const BLOCKED = ['EPERM', 'EACCES', 'EBUSY']
const BY_HAND = 'run the install line from github.com/Parapass/verse with Deezer closed.'
const REFUSED =
  process.platform === 'darwin'
    ? 'macOS did not allow the update. Allow Deezer under System Settings › Privacy & Security › App Management, or '
    : 'Verse could not change Deezer’s files. Try again, or '

function isRunning(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

async function install({ pid, archive }) {
  for (let i = 0; isRunning(pid); i++) {
    if (i === 150) throw Error('Deezer did not close.')
    await sleep(200)
  }
  // Windows keeps files for a moment after the last process has gone.
  for (let i = 0; ; i++) {
    try {
      return await main(['update', ...(archive ? ['--archive', archive] : [])])
    } catch (error) {
      if (!BLOCKED.includes(error.code) || i === 20) throw error
      await sleep(500)
    }
  }
}

/** The command that opens Deezer. */
function opening({ execPath, archive, shortcut, args = [] }) {
  if (shortcut) {
    const [, command, folder] = /^Exec="([^"]+)" "([^"]+)" %U$/m.exec(fs.readFileSync(shortcut, 'utf8'))
    return [command, [folder, ...args]]
  }
  // As the Dock does, or macOS would take it for a part of this.
  if (process.platform === 'darwin')
    return ['/usr/bin/open', ['-n', path.resolve(archive, '../../..'), ...(args.length ? ['--args', ...args] : [])]]
  return [execPath, args]
}

/** Keep this release where install.sh and install.ps1 have theirs, for uninstalling. */
function keep() {
  const made = path.join(__dirname, '..')
  const folder = path.dirname(made)
  if (!/^update-\w{6}$/.test(path.basename(folder))) return
  const place = path.join(path.dirname(folder), 'package')
  fs.rmSync(place, { recursive: true, force: true })
  fs.renameSync(made, place)
  fs.rmSync(folder, { recursive: true, force: true })
}

async function run(options) {
  let done = false
  try {
    await install(options)
    done = true
  } catch (error) {
    const reason = BLOCKED.includes(error.code) ? REFUSED + BY_HAND : 'Verse was not updated: ' + error.message
    fs.writeFileSync(options.note, JSON.stringify({ problem: reason }))
  }
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_NO_ASAR
  const [command, args] = opening(options)
  spawn(command, args, { env, detached: true, stdio: 'ignore' }).unref()
  if (done) keep()
}

if (require.main === module) {
  run(JSON.parse(process.argv[2])).catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
module.exports = { opening }
