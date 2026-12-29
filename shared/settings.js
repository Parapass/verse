// The settings both apps have: their defaults, names and ranges. A setting
// added here shows up in both.
import { addButton, h } from './util.js'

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
}

/** The Lyrics page. A string starts a group. `verb` is how a line is chosen. */
export const lyricsSettings = (fonts, verb) => [
  'Text',
  choice('Font', 'font', Object.keys(fonts)),
  range('Text size', 'size', 26, 64, 2, ' px'),
  choice('Alignment', 'align', ['Left', 'Center', 'Right']),
  range('Blur inactive lines', 'blur', 0, 6, 1, ' px'),
  range('Finish lines early', 'early', 0, 300, 10, ' ms'),
  toggle('Finish every line early', 'earlyAll'),
  toggle('Glow on held words', 'glow'),
  toggle('Show translations', 'translations'),
  toggle('Use Deezer’s translations', 'deezerTranslations'),
  toggle('Background vocal formatting', 'brackets'),
  'Timing',
  range('Global offset', 'offset', -3000, 3000, 50, ' ms'),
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

/** The settings for lyrics kept on the device (cache.js). `reset` deletes them
 *  and resolves to whether that worked. The button asks for a second press. */
export function renderSavedLyrics(fields, { count, reset, press }) {
  const state = h('p', { class: 'hint', role: 'status' })
  const tell = async (before = '') => {
    const songs = await count()
    state.textContent = before + (songs === null ? '' : songs === 1 ? '1 song is saved.' : `${songs} songs are saved.`)
  }
  const label = 'Delete all saved lyrics'
  let timer
  const button = addButton(fields, label, async () => {
    clearTimeout(timer)
    if (button.textContent === label) {
      button.textContent = press + ' again to delete'
      timer = setTimeout(() => (button.textContent = label), 4000)
      return
    }
    button.textContent = label
    if (await reset()) await tell('Deleted. ')
    else state.textContent = 'Could not delete them. Try again.'
  })
  fields.append(
    state,
    h('p', { class: 'hint', textContent: 'Songs get their lyrics again when you play them. Imported TTML stays.' }),
  )
  tell()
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
