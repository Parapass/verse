// Which modules there are and whether they are on. A module has one persistent
// flag and may register cleanup for its listeners.

/** Name and description, in the order of the Modules page. */
export const MODULE_SPECS = {
  sidebar: ['Now Playing', 'Artwork, lyrics and credits in a resizable sidebar.'],
  lyrics: ['Spicy Lyrics', 'Synced lyrics, the expanded view and its background. Replaces Deezer’s lyrics buttons.'],
  menu: ['Track menus', 'Right-click a track to open its menu at the mouse, sorted like Spotify’s.'],
  tweaks: ['Tweaks', 'Small fixes and extras. Choose which on the Tweaks page.'],
}
/** The Tweaks page: under each heading its switches, with the modules they turn on and
 *  off. Those run only while Tweaks is on. */
export const TWEAKS = {
  Sound: [
    [['quality'], 'Sound quality', 'The playing song’s format in the player bar, such as FLAC, 24-bit / 96 kHz.'],
    [
      ['exclusive'],
      'Exclusive lossless',
      'Unchanged sound, with your sound device to itself. Needs Lossless quality, full volume and normalization off.',
    ],
  ],
  Songs: [
    [['details'], 'Track details', 'Label, ISRC, UPC and release dates, from any track’s menu.'],
    [['rows'], 'Heart next to the time', 'Also hides the three dots while Track menus is on: right-click instead.'],
    [['compact'], 'Compact tracklists', 'Lower rows without covers.'],
  ],
  Releases: [
    [['releases'], 'Real release dates', 'An album’s own release date, not the original one.'],
    [['bell'], 'New releases right away', 'Checks for new music from artists you follow more often.'],
  ],
  'Your music and profile': [
    [['uploads', 'covers'], 'Local songs', 'Upload M4A files, and add covers to your own songs.'],
    [
      ['profile'],
      'Profile extras',
      'Your plan and country on your profile, a button to change your picture, and one to share any profile.',
    ],
    [
      ['listening'],
      'Listening time',
      'Tracks played and minutes listened on your profile, for all time or the last days.',
    ],
  ],
  Other: [
    [
      ['top', 'links', 'copyright', 'rail'],
      'Small improvements',
      'More top tracks on artist pages, direct share links, © and ℗ symbols, and a scrollbar that ends above the player.',
    ],
  ],
}
/** What tells others what the user plays. On the Sharing page, apart from the tweaks. */
export const SHARING = {
  scrobble: ['Scrobbling', 'Adds what you play to Last.fm and scrobble.now.'],
  discord: [
    'Discord status',
    'Shows friends the song you’re listening to, with its cover and time, while Discord is open on this computer.',
  ],
}
const TWEAK_IDS = new Set(Object.values(TWEAKS).flatMap((group) => group.flatMap(([ids]) => ids)))
// Off until the user turns them on.
const MODULES_OFF = new Set(['compact', 'exclusive', 'scrobble', 'discord'])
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
    [...Object.keys(MODULE_SPECS), ...Object.keys(SHARING), ...TWEAK_IDS].map((id) => [
      id,
      typeof saved[id] === 'boolean' ? saved[id] : !MODULES_OFF.has(id),
    ]),
  )
  const runs = (id) => switches[id] && (!TWEAK_IDS.has(id) || switches.tweaks)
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
      for (const each of id === 'tweaks' ? [id, ...TWEAK_IDS] : [id]) {
        if (state[each] === runs(each)) continue
        state[each] = runs(each)
        apply(each)
      }
    },
  }
}
