// Names of distributors, by Deezer's provider ID, for Track details. The user's
// own are in providers.json in Verse's folder (paths.cjs) and win over the
// shared ones, which come from the repository or else from the bundled file.
const fs = require('node:fs')
const path = require('node:path')

const local = path.join(require('./paths.cjs').configDir(), 'providers.json')
const bundled = path.join(__dirname, '../providers.json')
const cache = path.join(path.dirname(local), 'providers.shared.json')

// --------------------------------------------------------------- the files

const validID = (id) => /^\d{1,15}$/.test(id)

/** A checked copy of { id: name }. Throws on anything else. */
function clean(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Expected a provider dictionary')

  const entries = Object.entries(data)
  if (entries.length > 10000) throw Error('Too many provider entries')

  const out = {}
  for (const [id, name] of entries) {
    if (!validID(id) || typeof name !== 'string' || !name.trim() || name.length > 100 || /[\x00-\x1f]/.test(name)) {
      throw Error('Invalid provider entry')
    }
    out[id] = name.trim()
  }
  return out
}

function read(file) {
  try {
    return clean(JSON.parse(fs.readFileSync(file, 'utf8')))
  } catch (e) {
    if (e.code === 'ENOENT') return {}
    throw e
  }
}

function write(file, data) {
  const contents = JSON.stringify(clean(data), null, 2) + '\n'
  fs.mkdirSync(path.dirname(file), { recursive: true })

  const temp = file + '.' + process.pid + '.tmp'
  fs.writeFileSync(temp, contents, { mode: 0o600, flag: 'wx' })
  fs.renameSync(temp, file)
}

/** Add the user's names to the bundled ones, to be committed. */
function merge(file = local, target = bundled) {
  write(target, { ...read(target), ...read(file) })
}

// -------------------------------------------------------- the shared names

const SHARED = 'https://raw.githubusercontent.com/Parapass/verse/main/providers.json'

async function download() {
  const response = await fetch(SHARED, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw Error('HTTP ' + response.status)
  const text = await response.text()
  if (text.length > 4 * 1024 * 1024) throw Error('Too large')
  return text
}

/** Fetch the shared names and keep them. Null when that fails. */
async function refresh(target = cache, load = download) {
  try {
    const data = clean(JSON.parse(await load()))
    write(target, data)
    return data
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- the page

// Once per start.
let startup

/** Give the page the names, and save the ones it changes. */
async function attach(contents, file = local, update = () => (startup ??= refresh())) {
  const run = (code) => contents.executeJavaScript("location.origin==='https://www.deezer.com' ? (" + code + ') : null')

  const pending = update()

  let defaults
  try {
    defaults = fs.existsSync(cache) ? read(cache) : read(bundled)
  } catch {
    defaults = read(bundled)
  }

  // Names from before there was a file are in the page's storage.
  const stored = read(file)
  const legacy = await run(`
    Object.fromEntries(
      Object.keys(localStorage)
        .filter(k=>/^verse\\.provider\\.\\d{1,15}$/.test(k))
        .map(k=>[k.slice(15),localStorage.getItem(k)])
    )
  `)
  if (!legacy) return

  const names = { ...clean(legacy), ...stored }
  if (!fs.existsSync(file) || JSON.stringify(names) !== JSON.stringify(stored)) write(file, names)

  await run(`(()=>{
    const defaults=${JSON.stringify(defaults)},
      names=${JSON.stringify(names)}
    for(const [id,name] of Object.entries(names))
      localStorage.setItem('verse.provider.'+id,name)
    window.verseProviderDefaults=defaults
  })()`)

  let active = true
  pending
    .then((data) => {
      if (active && data && !contents.isDestroyed()) {
        return run('window.verseProviderDefaults=' + JSON.stringify(data))
      }
    })
    .catch(() => {})

  let busy = false

  const stop = () => {
    active = false
    clearInterval(timer)
    contents.removeListener('did-start-navigation', navigate)
    contents.removeListener('destroyed', stop)
  }
  function navigate(event, url, inPage, main) {
    if (main && !inPage) stop()
  }

  const timer = setInterval(async () => {
    if (busy || contents.isDestroyed()) return

    busy = true
    try {
      const edits = await run('window.verseProviderChanges||null')
      if (!edits || !Object.keys(edits).length) return

      const data = read(file)
      for (const [id, value] of Object.entries(edits)) {
        if (!validID(id)) continue
        if (value === '') delete data[id]
        else Object.assign(data, clean({ [id]: value }))
      }
      write(file, data)

      // Saved, unless it was changed again meanwhile.
      await run(`(()=>{
        const q=window.verseProviderChanges;
        if(q)
          for(const [id,v] of Object.entries(${JSON.stringify(edits)}))
            if(q[id]===v)
              delete q[id]
      })()`)
    } catch {
      console.warn('Verse could not save provider names.')
    } finally {
      busy = false
    }
  }, 400)

  contents.on('did-start-navigation', navigate)
  contents.once('destroyed', stop)
}

if (require.main === module) {
  merge()
  console.log('Updated providers.json. Review git diff before committing.')
}

module.exports = { attach, merge, read, write, clean, refresh }
