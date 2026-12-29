// What the whole app shares: the current track and view, and events between
// features. `track` and `view` are live: importers always see the latest.
import { createEvents } from '../../shared/events.js'

/** The current Deezer track: id, title, artist(s), album, isrc, duration, art. */
export let track = {}
/** '' (closed), 'side' (sidebar) or 'lyrics' (full screen). */
export let view = ''
/** This song's own lyrics offset, in milliseconds. */
export let songOffset = 0

export const player = () => window.dzPlayer
export const currentSong = () => player()?.getCurrentSong?.() || {}
export const COVER_URL = (picture) =>
  `https://e-cdns-images.dzcdn.net/images/cover/${picture}/800x800-000000-80-0-0.jpg`
/** Where something about a song is kept in localStorage. */
export const songKey = (name, id = track.id) => `verse.${name}.${id}`

/** The path of Deezer's page, such as /us/album/1. The desktop app has it after a
 *  #, and location.pathname never changes there. */
export const pagePath = ({ hash, pathname } = location) => (hash.startsWith('#/') ? hash.slice(1) : pathname)

// ------------------------------------------------------------------ events

// track: another song      art: another cover      view: opened or closed
// config: a setting changed (key)      module: a module was switched (id)
// switched: everything has followed that      lyrics: other lyrics are shown (data)
export const { on, emit } = createEvents()

// ------------------------------------------------------------------- state

export function setTrack(next) {
  track = next
  songOffset = Number(localStorage.getItem(songKey('offset')) || 0)
  emit('track')
}
export function setSongOffset(ms) {
  songOffset = ms
  localStorage.setItem(songKey('offset'), String(ms))
}
export function setArt(art) {
  track.art = art
  emit('art')
}
/** Only for sidebar.js, whose setView does the rest. */
export const setViewName = (next) => (view = next)
