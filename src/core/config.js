// The settings, kept in localStorage.
import { DEFAULTS as SHARED } from '../../shared/settings.js'
import { stored } from '../../shared/util.js'

const STORAGE_CONFIG = 'verse.cfg'
export const SIDEBAR_MIN = 245
export const SIDEBAR_MAX = 720
const SIDEBAR_DEFAULT = 382

export const DEFAULTS = {
  ...SHARED,
  width: SIDEBAR_DEFAULT,
  cover: true,
  appIcon: 'Purple',
  accent: 'Original',
  fps: 120,
  makers: 'Above',
  listening: 'All time',
  // The sound device of exclusive lossless, '' for the system's default.
  output: '',
  outputName: '',
  lead: 500,
  direct: false,
  scrobbleAt: 50,
  scrobbleLong: true,
  scrobbleMain: true,
  scrobbleFeat: true,
  scrobbleUploads: true,
  scrobbleNow: true,
  discordLine: 'Artist',
  discordTime: true,
  discordButton: true,
  discordSpotify: true,
  numbersAlbums: true,
  numbersPlaylists: true,
  numbersLoved: true,
  numbersArtists: true,
  numbersOther: true,
}
const storedConfig = stored(STORAGE_CONFIG, {})
export const config = { ...DEFAULTS, ...storedConfig }
export const saveConfig = () => localStorage.setItem(STORAGE_CONFIG, JSON.stringify(config))
export function resetConfig() {
  for (const key of Object.keys(config)) delete config[key]
  Object.assign(config, DEFAULTS)
  saveConfig()
}

// What these were called at first.
const OLD_MAKERS = {
  Always: 'Above',
  'Above the lyrics': 'Above',
  'Taking turns': 'Alternating',
  'Below the lyrics': 'Below',
}
config.makers = OLD_MAKERS[config.makers] || config.makers
// Midnight was removed.
if (config.bg === 'Midnight') config.bg = DEFAULTS.bg
// Versions 3 and 4 were tried for a day and never released. They changed these
// lyrics settings, which go back to what they were.
const triedLook = storedConfig.version === 3 || storedConfig.version === 4
if (triedLook) {
  if (config.font === 'Deezer') config.font = DEFAULTS.font
  if (config.blur === 0) config.blur = DEFAULTS.blur
  if (config.glow === false) config.glow = DEFAULTS.glow
  config.version = 2
  saveConfig()
}
// Version 2 made solid black (like Deezer) the default background, and
// replaced the old presets (`mode`) with separate settings.
if (storedConfig.version !== 2 && !triedLook) {
  if (config.mode === 'Minimal') config.artwork = false
  if (config.mode === 'Simple') config.blur = 0
  delete config.mode
  config.bg = 'Black'
  config.version = 2
  saveConfig()
}
