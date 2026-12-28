// How Verse and Deezer look: fonts, app color, app icon, and the Appearance page.
import { COLORS, ORIGINAL_COLOR, SOFT, contrastWithWhite, inkOn, logo, rgbOf, shade } from '../shared/colors.js'
import { BACKGROUND_SETTINGS, choice, lyricsStyle, range, toggle } from '../shared/settings.js'
import { h, stored } from '../shared/util.js'
import { emit, on } from './core/app.js'
import { DEFAULTS, SIDEBAR_MAX, SIDEBAR_MIN, config, saveConfig } from './core/config.js'
import { enabled } from './core/modules.js'
import { host, panel } from './core/shell.js'
import { PAGES, note } from './settings.js'

/** Lyric fonts. Deezer Product and Deezer Headline are loaded by
 *  deezer.com itself; the rest fall back to whatever the system has. */
export const FONTS = {
  Inter: ['Inter, system-ui, sans-serif', '100%', '-0.035em'],
  Deezer: ["'Deezer Product', Inter, system-ui, sans-serif", '100%', '0'],
  'Deezer Headline': ["'Deezer Headline VF', Inter, system-ui, sans-serif", '75%', '-0.01em'],
  System: ['system-ui, sans-serif', '100%', '-0.02em'],
  Serif: ["Georgia, 'Noto Serif', 'DejaVu Serif', serif", '100%', '-0.01em'],
  Mono: ["'JetBrains Mono', 'DejaVu Sans Mono', ui-monospace, monospace", '100%', '-0.03em'],
}

// The background had a module of its own. Off is now the background Black.
const flags = stored('verse.modules.v1', {})
if (flags?.effects === false) {
  config.bg = 'Black'
  saveConfig()
  delete flags.effects
  localStorage.setItem('verse.modules.v1', JSON.stringify(flags))
}

on('config', () => {
  const vars = lyricsStyle(config, FONTS)
  for (const [name, value] of Object.entries(vars)) host.style.setProperty('--' + name, value)
  const { place, motion, artwork, cover, translations } = config
  const bg = enabled.lyrics ? config.bg : 'Black'
  Object.assign(panel.dataset, { place, bg, motion, artwork, cover, translations })
  applyAccent()
})

// -------------------------------------------------------------- app color

/** For the app color and the app icon. Original keeps Deezer's own. */
const CHOICES = [...COLORS, ['Original', 'Original', ORIGINAL_COLOR]]
const colorOf = (name) => CHOICES.find((choice) => choice[0] === name)?.[2]

// Deezer paints its buttons, links and highlights in shades of one accent
// color, numbered 50 (pale) to 150 (deep), with symbols on top in onAccent.
// Verse replaces the shades, whichever accent is chosen in Deezer.
const SHADES = {
  50: 0.88,
  60: 0.75,
  70: SOFT,
  80: 0.38,
  90: 0.15,
  100: 0,
  110: -0.15,
  120: -0.35,
  130: -0.56,
  140: -0.7,
  150: -0.81,
}
const accentStyles = new CSSStyleSheet()
document.adoptedStyleSheets = [...document.adoptedStyleSheets, accentStyles]

function accentRules(color) {
  const dark = rgbOf(color)
  // On Deezer's light theme a pale color would not show.
  let light = dark
  while (contrastWithWhite(light) < 1.7) light = shade(light, -0.04)
  const css = (rgb) => `rgb(${rgb.join(' ')})`
  const vars = {}
  for (const [step, amount] of Object.entries(SHADES)) {
    vars[`tempo-colors-darkPrimary-${step}`] = css(shade(dark, amount))
    vars[`tempo-colors-lightPrimary-${step}`] = css(shade(light, amount))
  }
  // Black or white symbols, whichever is readable.
  const ink = inkOn(dark)
  const softer = ink[0] ? -0.1 : 0.1
  for (const kind of ['icon', 'text']) {
    vars[`tempo-colors-${kind}-accent-onAccent-default`] = css(ink)
    vars[`tempo-colors-${kind}-accent-onAccent-hovered`] = css(shade(ink, softer))
    vars[`tempo-colors-${kind}-accent-onAccent-pressed`] = css(shade(ink, softer * 1.5))
  }
  // Older parts of Deezer.
  Object.assign(vars, {
    'color-accent-main': css(dark),
    'color-accent-strong': css(shade(dark, SHADES[110])),
    'color-accent-weak': css(shade(dark, SHADES[80])),
    'color-accent-light': css(shade(dark, SHADES[70])),
    'verse-accent': css(dark),
    // Verse's own text and symbols in that color.
    'verse-accent-soft': css(shade(dark, SHADES[70])),
    'verse-accent-ink': css(ink),
  })
  const lines = Object.entries(vars).map(([name, value]) => `--${name}: ${value} !important;`)
  return `:root, [data-theme] { ${lines.join(' ')} }`
}

function applyAccent() {
  const color = config.accent !== 'Original' && colorOf(config.accent)
  accentStyles.replaceSync(color ? accentRules(color) : '')
}

function addSwatches(fields, key, label, face) {
  const swatches = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': label })
  for (const [name, title, color] of CHOICES) {
    const input = h('input', { type: 'radio', name: key, value: name, checked: config[key] === name })
    input.onchange = () => {
      config[key] = name
      saveConfig()
      emit('config', key)
    }
    swatches.append(h('label', { title }, input, face(name, color), h('small', { textContent: title })))
  }
  fields.append(swatches)
}

function renderAccentSettings(fields) {
  addSwatches(fields, 'accent', 'App color', (name, color) => {
    const face = h('span', { class: 'color' })
    if (name === 'Original') face.textContent = 'D'
    else face.style.background = color
    return face
  })
  fields.append(
    note('The play button, highlights and links in Deezer. Original is the color chosen in Deezer’s settings.'),
  )
}

function renderIconSettings(fields) {
  addSwatches(fields, 'appIcon', 'App icon', (name, color) => {
    const face = h('span', { class: name === 'Original' ? 'original' : '' })
    face.innerHTML = logo(color)
    return face
  })
  fields.append(note('The taskbar and tray icon. Original is Deezer’s own, with its dark background.'))
}

// icon.cjs draws the icon, through boot.cjs, which asks for the color here.
// Only the Linux shortcut can carry one.
window.verseAppIcon = () => (colorOf(config.appIcon) ? config.appIcon : DEFAULTS.appIcon)

PAGES.Appearance.items.push(
  'App color',
  renderAccentSettings,
  ...(/linux/i.test(navigator.platform) ? ['App icon', renderIconSettings] : []),
  ...BACKGROUND_SETTINGS,
  'Cover and sidebar',
  toggle('Cover in expanded lyrics', 'artwork'),
  choice('Cover placement', 'place', ['Left', 'Right']),
  toggle('Cover in sidebar', 'cover'),
  range('Sidebar width', 'width', SIDEBAR_MIN, SIDEBAR_MAX, 1, ' px'),
)
