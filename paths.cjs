const path = require('node:path')

/** Where Deezer may be installed. */
function candidates(platform, home, env) {
  if (platform === 'win32') {
    const join = path.win32.join
    const roots = [
      join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Programs'),
      env.ProgramFiles,
      env['ProgramFiles(x86)'],
    ].filter(Boolean)

    return roots.flatMap((base) =>
      ['deezer-desktop', 'Deezer'].map((name) => join(base, name, 'resources', 'app.asar')),
    )
  }

  if (platform === 'darwin') {
    return ['/Applications', path.posix.join(home, 'Applications')].flatMap((base) =>
      ['Deezer.app', 'Deezer Desktop.app'].map((name) => path.posix.join(base, name, 'Contents/Resources/app.asar')),
    )
  }

  return ['/usr/share/deezer/app.asar', '/opt/Deezer/resources/app.asar', '/opt/deezer-desktop/resources/app.asar']
}

/** Whether a package.json is that of a Deezer Verse knows. */
function compatible(pkg) {
  return (
    ['deezer-desktop', 'deezer'].includes(String(pkg.name).toLowerCase()) && /^(?:\.\/)?build\/main\.js$/.test(pkg.main)
  )
}

/** Where Verse keeps what the user can edit: provider names and mods. */
function configDir(platform = process.platform, home = require('node:os').homedir(), env = process.env) {
  const root =
    platform === 'win32'
      ? env.APPDATA
      : platform === 'darwin'
        ? path.join(home, 'Library', 'Application Support')
        : env.XDG_CONFIG_HOME

  return path.join(root || path.join(home, '.config'), 'Verse')
}

module.exports = { candidates, compatible, configDir }
