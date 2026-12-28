// Community mods (docs/MODS.md): reads the .js files in the mods folder and
// hands them to the page, which runs only those the user turned on.
const fs = require('node:fs')
const path = require('node:path')
const { configDir } = require('./paths.cjs')

const MAX_MODS = 50
const MAX_SIZE = 1024 * 1024
const folder = () => path.join(configDir(), 'mods')

/** `@name` and `@description` from the comment lines a mod starts with. */
function header(source) {
  const info = {}
  for (const line of source.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!/^\s*(\/\/.*)?$/.test(line)) break
    const [, key, value] = line.match(/^\s*\/\/\s*@(name|description)\s+(.+?)\s*$/) || []
    if (key) info[key] = value.slice(0, 200)
  }
  return info
}

/** Each mod as { file, script }: code for the page that registers the mod
 *  without running it, or reports why it could not be loaded. */
function scripts(directory = folder()) {
  let names
  try {
    names = fs.readdirSync(directory)
  } catch {
    return []
  }
  return names
    .filter((name) => /^[\w-][\w.-]{0,80}\.js$/.test(name))
    .sort()
    .slice(0, MAX_MODS)
    .map((file) => {
      try {
        const full = path.join(directory, file)
        const stat = fs.statSync(full)
        if (!stat.isFile()) throw Error('not a file')
        if (stat.size > MAX_SIZE) throw Error('larger than 1 MB')
        const source = fs.readFileSync(full, 'utf8')
        // Compiles without running. Also refuses a file that closes the
        // function around it early, whose rest would run while it is off.
        new Function('verse', source)
        const info = JSON.stringify({ file, ...header(source) })
        return { file, script: `window.verseLoadMod?.(${info},function(verse){${source}\n});void 0` }
      } catch (error) {
        const reason = JSON.stringify(String(error.message))
        return { file, script: `window.verseModFailed?.(${JSON.stringify(file)},${reason});void 0` }
      }
    })
}

async function attach(contents) {
  for (const { file, script } of scripts()) {
    if (contents.isDestroyed()) return
    if (file === 'play-counts.js')
      require('./charts.cjs')
        .attach(contents)
        .catch(() => {})
    await contents.executeJavaScript(script).catch(() => console.warn('Verse could not load the mod ' + file))
  }
}
module.exports = { attach, scripts, folder }
