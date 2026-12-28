// Community mods: files from the mods folder, which boot.cjs reads and hands
// over here. A mod is a module like Verse's own, off until the user turns it
// on, and none of its code runs before that. docs/MODS.md describes the API.
import { h } from '../shared/util.js'
import { on, player, track, view } from './core/app.js'
import { config } from './core/config.js'
import { addModule, enabled, mountModule } from './core/modules.js'
import { root } from './core/shell.js'
import { gateway, songById } from './core/gateway.js'
import { modItems } from './menus.js'
import { addTrackNumbers } from './track-numbers.js'
import { PAGES, addModuleSwitch, note, renderSettings, settingsDialog } from './settings.js'

const API_VERSION = 1
const EVENTS = ['track', 'view', 'lyrics', 'config']

/** By module id: { file, name, description, error }. */
const mods = new Map()
/** Files that could not be read as a mod: { file, error }. */
const broken = []

const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))

/** What a mod gets as `verse`, and how to undo all it did with that. */
function createApi(id) {
  const undo = []
  const report = (error) => {
    console.error(`Verse mod ${mods.get(id).file}:`, error)
    mods.get(id).error = String(error?.message || error)
    if (settingsDialog.open) renderSettings()
  }
  /** A mod's function that cannot break Verse when it throws. */
  const guard =
    (run) =>
    (...details) => {
      try {
        Promise.resolve(run(...details)).catch(report)
      } catch (error) {
        report(error)
      }
    }
  function style(target, css) {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    target.adoptedStyleSheets = [...target.adoptedStyleSheets, sheet]
    undo.push(() => (target.adoptedStyleSheets = target.adoptedStyleSheets.filter((other) => other !== sheet)))
  }
  const storageKey = (key) => `verse.${id}.${key}`
  const details = {
    track: () => copy({ ...track }),
    view: () => view,
    config: () => copy(config),
    lyrics: (data) => copy({ source: data.source, writers: data.writers, rows: (data.rows || []).map(plainRow) }),
  }
  const api = {
    version: API_VERSION,
    h,
    player,
    get track() {
      return details.track()
    },
    get view() {
      return view
    },
    get config() {
      return details.config()
    },
    on(event, listener) {
      if (!EVENTS.includes(event)) throw Error('Unknown event: ' + event)
      const run = guard(listener)
      const stop = on(event, (data) => run(details[event](data)))
      undo.push(stop)
      return stop
    },
    onStop: (cleanup) => void undo.push(guard(cleanup)),
    style: (css) => style(root, css),
    pageStyle: (css) => style(document, css),
    addMenuItem({ label, icon = 'star', run }) {
      const item = { key: id.replace(/\W/g, '-') + '-' + undo.length, label: String(label), icon, run: guard(run) }
      modItems.add(item)
      undo.push(() => modItems.delete(item))
    },
    addTrackNumbers: (get, label) => void undo.push(addTrackNumbers(get, report, label)),
    async song(id) {
      const song = await songById(String(id))
      return {
        id: String(id),
        title: [song.SNG_TITLE, song.VERSION].filter(Boolean).join(' '),
        artist: song.ART_NAME || '',
        album: song.ALB_TITLE || '',
        albumId: String(song.ALB_ID || ''),
        isrc: song.ISRC || '',
        duration: Number(song.DURATION) || 0,
      }
    },
    async album(id) {
      const { DATA } = await gateway('deezer.pageAlbum', {
        alb_id: String(id),
        lang: 'en',
        tab: 0,
        header: true,
        nb: 0,
      })
      return { id: String(id), title: DATA.ALB_TITLE || '', artist: DATA.ART_NAME || '', upc: DATA.UPC || '' }
    },
    storage: {
      get(key, fallback = null) {
        try {
          return JSON.parse(localStorage.getItem(storageKey(key))) ?? fallback
        } catch {
          return fallback
        }
      },
      set: (key, value) => localStorage.setItem(storageKey(key), JSON.stringify(value)),
      remove: (key) => localStorage.removeItem(storageKey(key)),
    },
  }
  return {
    api: Object.freeze(api),
    report,
    stop: () => {
      while (undo.length) undo.pop()()
    },
  }
}
/** A lyric line without what drawing it added. */
const plainRow = ({ at, end, text, words, translation, bg }) => ({
  at,
  end,
  text,
  translation,
  words: words?.map(({ at, end, text }) => ({ at, end, text })),
  background: bg?.text,
})

/** boot.cjs calls this for each file: `run(verse)` is the file itself. */
window.verseLoadMod = ({ file, name, description }, run) => {
  const id = 'mod:' + file.replace(/\.js$/, '')
  if (mods.has(id)) return
  mods.set(id, { file, name: name || file, description: description || '', error: '' })
  addModule(id)
  mountModule(id, () => {
    const mod = createApi(id)
    mods.get(id).error = ''
    try {
      run(mod.api)
    } catch (error) {
      mod.stop()
      mod.report(error)
    }
    return mod.stop
  })
  if (settingsDialog.open) renderSettings()
}
window.verseModFailed = (file, error) => {
  broken.push({ file, error })
  if (settingsDialog.open) renderSettings()
}

PAGES.Modules.items.splice(1, 0, 'Community mods', (fields) => {
  if (!mods.size && !broken.length) {
    fields.append(note('None installed. Put .js files in the Verse mods folder and restart Deezer.'))
    return
  }
  fields.append(
    note(
      'Made by other people, not by Verse. A mod you turn on can do anything you can do on Deezer, including reading your account. Only use ones you trust.',
    ),
  )
  for (const [id, { file, name, description, error }] of mods) {
    const failed = error && enabled[id] ? 'Stopped working: ' + error : ''
    addModuleSwitch(fields, id, name, failed || [description, file].filter(Boolean).join(' · '))
  }
  for (const { file, error } of broken) fields.append(note(`${file} could not be loaded: ${error}`))
})
