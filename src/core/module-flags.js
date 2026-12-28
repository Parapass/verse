// Which modules there are and whether they are on. A module has one persistent
// flag and may register cleanup for its listeners.

/** Name and description, in the order of the Modules page. */
export const MODULE_SPECS = {
  sidebar: ['Now Playing', 'Artwork, lyrics and credits in a resizable sidebar.'],
  lyrics: ['Spicy Lyrics', 'Synced lyrics, the expanded view and its background. Replaces Deezer’s lyrics buttons.'],
  menu: ['Track menus', 'Right-click a track to open its menu at the mouse, sorted like Spotify’s.'],
  tweaks: ['Tweaks', 'Small fixes and extras. Choose which on the Tweaks page.'],
}
/** The Tweaks page. Each is a module too, on only while Tweaks is. */
export const TWEAK_SPECS = {
  details: ['Track details', 'Label, ISRC, UPC and release dates, from any track’s menu.'],
  uploads: ['M4A uploads', 'Upload M4A files under My MP3s, and name files that lack an artist.'],
  covers: [
    'Covers for local songs',
    'Add a cover to your own MP3s from their menu. New uploads keep the one in the file.',
  ],
  releases: [
    'Real release dates',
    'Album pages and deluxe versions show their own release date, not the original one.',
  ],
  bell: [
    'New releases right away',
    'Checks the artists you follow every minute around midnight on the Line Islands, and midnight and noon in New York. New releases appear in Deezer’s notifications.',
  ],
  copyright: ['Copyright symbols', '© and ℗ before the copyright lines on album pages.'],
  links: ['Direct share links', 'Share copies a deezer.com link instead of a short one.'],
  rows: [
    'Heart next to the time',
    'Hides the three dots of songs too, while Track menus is on: right-click a song for its menu.',
  ],
  top: ['More top tracks', 'Artist pages show five top tracks instead of four, and up to ten with Show more.'],
  compact: ['Compact tracklists', 'Lower rows without covers, to see more songs at once.'],
  rail: ['Player scrollbar', 'The page’s scrollbar stops above the player.'],
}
// Off until the user turns them on.
const MODULES_OFF = new Set(['compact'])
export function createModules(storage) {
  const key = 'verse.modules.v1'
  function readFlags() {
    try {
      const flags = JSON.parse(storage.getItem(key))
      if (flags && typeof flags === 'object' && !Array.isArray(flags)) return flags
    } catch {}
    return {}
  }
  const saved = readFlags()
  /** Each switch as the user set it, and whether the module runs. */
  const switches = Object.fromEntries(
    [...Object.keys(MODULE_SPECS), ...Object.keys(TWEAK_SPECS)].map((id) => [
      id,
      typeof saved[id] === 'boolean' ? saved[id] : !MODULES_OFF.has(id),
    ]),
  )
  const runs = (id) => switches[id] && (!Object.hasOwn(TWEAK_SPECS, id) || switches.tweaks)
  const state = Object.fromEntries(Object.keys(switches).map((id) => [id, runs(id)]))
  const handlers = new Map()
  const cleanup = new Map()
  function apply(id) {
    for (const stop of cleanup.get(id) || []) stop?.()
    cleanup.delete(id)
    if (state[id])
      cleanup.set(
        id,
        (handlers.get(id) || []).map((start) => start()),
      )
  }
  return {
    state,
    /** A module that is not built in (mods.js). Off until turned on. */
    add(id) {
      if (Object.hasOwn(state, id)) throw Error('There is already a module ' + id)
      state[id] = switches[id] = saved[id] === true
    },
    /** A module may have several of these. */
    mount(id, start) {
      handlers.set(id, [...(handlers.get(id) || []), start])
      if (state[id]) cleanup.set(id, [...(cleanup.get(id) || []), start()])
    },
    set(id, enabled) {
      if (!Object.hasOwn(state, id) || typeof enabled !== 'boolean' || switches[id] === enabled) return
      // Preserve local-only flags written by other editions in the same profile.
      storage.setItem(key, JSON.stringify({ ...readFlags(), [id]: enabled }))
      switches[id] = enabled
      for (const each of id === 'tweaks' ? [id, ...Object.keys(TWEAK_SPECS)] : [id]) {
        if (state[each] === runs(each)) continue
        state[each] = runs(each)
        apply(each)
      }
    },
  }
}
