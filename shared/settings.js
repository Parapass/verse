// The settings both apps have: their defaults, names and ranges. A setting
// added here shows up in both.
import { h } from './util.js'

export const toggle = (label, key) => ({ label, key, type: 'toggle' })
export const choice = (label, key, options) => ({ label, key, type: 'choice', options })
export const range = (label, key, min, max, step, unit) => ({ label, key, type: 'range', min, max, step, unit })

export const DEFAULTS = {
  size: 42,
  align: 'Left',
  blur: 2,
  bg: 'Black',
  motion: true,
  soft: false,
  dim: false,
  light: 65,
  artwork: true,
  place: 'Left',
  early: 100,
  earlyAll: false,
  glow: true,
  seek: true,
  translations: true,
  deezerTranslations: true,
  brackets: true,
  font: 'Inter',
  offset: 0,
  version: 2,
  smooth: true,
  delay: 5,
  // See sources.js.
  sources: 'spicy,apple,deezer',
  sourcesOff: '',
}

/** The Lyrics page. A string starts a group. `verb` is how a line is chosen. */
export const lyricsSettings = (fonts, verb) => [
  'Text',
  choice('Font', 'font', Object.keys(fonts)),
  range('Text size', 'size', 26, 64, 2, ' px'),
  choice('Alignment', 'align', ['Left', 'Center', 'Right']),
  range('Blur inactive lines', 'blur', 0, 6, 1, ' px'),
  toggle('Glow on held words', 'glow'),
  toggle('Background vocal formatting', 'brackets'),
  'Translations',
  toggle('Show translations', 'translations'),
  toggle('Use Deezer’s translations', 'deezerTranslations'),
  'Timing',
  range('Global offset', 'offset', -3000, 3000, 50, ' ms'),
  range('Finish lines early', 'early', 0, 300, 10, ' ms'),
  toggle('Finish every line early', 'earlyAll'),
  'Scrolling',
  toggle(verb + ' a line to seek', 'seek'),
  toggle('Smooth scrolling', 'smooth'),
  range('Resume following after', 'delay', 2, 15, 1, ' s'),
]
/** Settings that change the rows themselves, which are then drawn again. */
export const REDRAWS = ['brackets']

export const BACKGROUND_SETTINGS = [
  'Background',
  choice('Style', 'bg', ['Black', 'Kawarp', 'Artwork']),
  toggle('Animate background', 'motion'),
  toggle('Extra artwork blur', 'soft'),
  toggle('Darken background', 'dim'),
  range('Brightness', 'light', 20, 95, 5, '%'),
]

/** The side of a duet's second voice, away from the first. */
const DUET_SIDE = { Left: 'right', Center: 'right', Right: 'left' }

/** The CSS variables for how lyrics look. `fonts` maps a name to its family,
 *  width and letter spacing. */
export function lyricsStyle(config, fonts) {
  const [lyricFont, lyricStretch, lyricSpacing] = fonts[config.font] || fonts.Inter
  return {
    lyricFont,
    lyricStretch,
    lyricSpacing,
    size: config.size + 'px',
    align: config.align.toLowerCase(),
    duet: DUET_SIDE[config.align],
    blur: config.blur + 'px',
    washBlur: config.soft ? '110px' : '75px',
    light: (config.light / 100) * (config.dim ? 0.72 : 1),
  }
}

/** What says how many songs have lyrics kept on the device (cache.js), and the
 *  button that deletes them after a second press. `reset` does that and resolves
 *  to whether it worked. */
export function savedLyricsControls({ count, reset, press, label = 'Delete all saved lyrics' }) {
  const state = h('span', { role: 'status' })
  const tell = async (before = '') => {
    const songs = await count()
    state.textContent = before + (songs === null ? '' : songs === 1 ? '1 song is saved.' : `${songs} songs are saved.`)
  }
  let timer
  const button = h('button', { type: 'button', textContent: label })
  button.onclick = async () => {
    clearTimeout(timer)
    if (button.textContent === label) {
      button.textContent = press + ' again to delete'
      timer = setTimeout(() => (button.textContent = label), 4000)
      return
    }
    button.textContent = label
    if (await reset()) await tell('Deleted. ')
    else state.textContent = 'Could not delete them. Try again.'
  }
  tell()
  return { state, button }
}

/** The same as settings of their own, one below the other. */
export function renderSavedLyrics(fields, options) {
  const { state, button } = savedLyricsControls(options)
  fields.append(
    button,
    h('p', { class: 'hint' }, state),
    h('p', { class: 'hint', textContent: 'Songs get their lyrics again when you play them. Imported TTML stays.' }),
  )
}

export const SOURCE_NAMES = {
  spicy_lyrics: 'Spicy Lyrics',
  apple_music: 'Apple Music',
  deezer: 'Deezer',
  unknown: 'Unknown source',
}

/** Local TTML as stored: { rows, writers }, or just the rows from before
 *  songwriters were kept. Null when there is none. */
export function localLyrics(saved) {
  const local = Array.isArray(saved) ? { rows: saved } : saved
  if (!Array.isArray(local?.rows) || !local.rows.length) return null
  const writers = Array.isArray(local.writers) ? local.writers.filter((x) => typeof x === 'string') : []
  return { source: 'local', rows: local.rows, writers }
}
