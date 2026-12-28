// Changing Deezer.app breaks its signature, and macOS only opens signed apps.
// So Verse signs the app again on this Mac ("ad-hoc", without an Apple
// account), and keeps what that changes to put Deezer's own signature back.
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

function run(command, ...args) {
  const { status, stdout, stderr, error } = spawnSync(command, args, { encoding: 'utf8' })
  if (error) throw error
  return { ok: status === 0, stdout, stderr: stderr.trim() }
}

/** Copies over a file by replacing it: macOS remembers signatures per file. */
function replace(from, to) {
  const temp = to + '.verse'
  fs.copyFileSync(from, temp)
  fs.chmodSync(temp, fs.statSync(from).mode & 0o777)
  fs.renameSync(temp, to)
}

/** The signed app that has this Resources folder, or null. */
function signedApp(resources) {
  const contents = path.dirname(resources)
  if (!fs.existsSync(path.join(contents, '_CodeSignature'))) return null

  const app = path.dirname(contents)
  const plist = path.join(contents, 'Info.plist')
  const backups = path.join(resources, '.verse-backups')
  const saved = path.join(backups, 'signature')
  const name = fs.readFileSync(plist, 'utf8').match(/<key>CFBundleExecutable<\/key>\s*<string>([^<>/]+)<\/string>/)?.[1]
  if (!name) throw Error('Unsupported Deezer app. No changes made.')
  const files = ['Info.plist', '_CodeSignature/CodeResources', 'MacOS/' + name]

  function restore() {
    for (const file of files) replace(path.join(saved, path.basename(file)), path.join(contents, file))
  }

  return {
    /** Only a Deezer that is still as its maker signed it is changed. */
    verify() {
      const whole = run('codesign', '--verify', app)
      if (!whole.ok)
        throw Error("Deezer's signature is damaged. Reinstall Deezer first. No changes made.\n" + whole.stderr)
      const own = run('codesign', '--verify', '-R=anchor apple generic', app)
      if (!own.ok)
        throw Error(
          'This copy of Deezer was changed or re-signed by something else. ' +
            'Reinstall it from deezer.com, then run this again. No changes made.\n' +
            own.stderr,
        )
    },
    save() {
      fs.mkdirSync(saved, { recursive: true })
      for (const file of files) replace(path.join(contents, file), path.join(saved, path.basename(file)))
    },
    restore,
    /** Signs the app with its new archive, whose header has this SHA-256. */
    sign(header) {
      restore()
      // Which updates Deezer accepts: those from its maker, as before.
      const rule = run('codesign', '--display', '-r-', app).stdout.match(/^designated => .+$/m)?.[0]
      const text = fs.readFileSync(plist, 'utf8')
      const sealed = /(<key>ElectronAsarIntegrity<\/key>[\s\S]*?<string>)[a-f0-9]{64}(?=<\/string>)/
      fs.writeFileSync(
        plist,
        text.replace(sealed, (_all, before) => before + header),
      )
      const { ok, stderr } = run('codesign', '--force', '--sign', '-', ...(rule ? ['-r=' + rule] : []), app)
      if (!ok) throw Error('macOS could not sign Deezer. Verse is not installed.\n' + stderr)
      // Downloaded apps need a signature from Apple's developers to open. This
      // one had it (see verify) until now.
      run('xattr', '-dr', 'com.apple.quarantine', app)
    },
    /** Anything left inside the app would break Deezer's own signature. */
    clean() {
      fs.rmSync(backups, { recursive: true, force: true })
    },
  }
}

module.exports = { signedApp }
