// The colors for the app color and the app icon, and Deezer's heart in them.

/** Name (saved in the settings), label and color. Labels don't name
 *  brands. Android's tools/build.py reads this list too and
 *  makes a launcher icon for each, so it must stay valid JSON. */
export const COLORS = [
  ["Purple", "Purple", "#a238ff"],
  ["Green", "Emerald", "#1ed760"],
  ["AppleMusic", "Crimson", "#fa243c"],
  ["YouTube", "Scarlet", "#ff0000"],
  ["SoundCloud", "Soundflare", "#ff5500"],
  ["AmazonMusic", "Turquoise", "#25d1da"],
  ["Shazam", "Azure", "#0088ff"],
  ["Discord", "Iris", "#5865f2"],
  ["Genius", "Citrine", "#ffff64"],
  ["White", "White", "#ffffff"],
  ["Yellow", "Yellow", "#ffd60a"],
  ["Orange", "Orange", "#ff8c1a"],
  ["Red", "Red", "#ff4545"],
  ["Pink", "Pink", "#ff6eb4"],
  ["Blue", "Blue", "#3d8bff"],
  ["Mint", "Mint", "#5ee6b0"],
  ["Lavender", "Lavender", "#c19dff"],
  ["Gold", "Gold", "#d4af37"]
]
/** Deezer's own look, offered as Original. */
export const ORIGINAL_COLOR = '#a238ff'

/** '#rrggbb' as [r, g, b], or null. */
export const rgbOf = (color) => (color || '').match(/[0-9a-f]{2}/gi)?.map((part) => parseInt(part, 16)) || null
/** Mixes a color with white (up to 1) or black (down to -1). */
export const shade = (rgb, amount) => rgb.map((c) => Math.round(c + ((amount > 0 ? 255 : 0) - c) * Math.abs(amount)))
export const contrastWithWhite = (rgb) => {
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4))
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
}
/** Black or white, whichever is readable on the color. */
export const inkOn = (rgb) => (contrastWithWhite(rgb) < 3 ? [0, 0, 0] : [255, 255, 255])
/** The amount of white in the pale shade that text in the color gets. */
export const SOFT = 0.57

// Half of the heart: [centre x, centre y, radius x, radius y].
const LOGO_BARS = [
  [84, 183, 11, 42],
  [118, 192.5, 19, 94.5],
  [156.5, 208, 30, 135],
  [204, 243, 26, 147],
  [256, 292, 38, 146],
]
export const logo = (color) =>
  `<svg viewBox="73 73 366 366" aria-hidden="true" style="fill:${color};stroke:none">` +
  [...LOGO_BARS, ...LOGO_BARS.slice(0, 4).map(([x, ...rest]) => [512 - x, ...rest])]
    .map(([cx, cy, rx, ry]) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/>`)
    .join('') +
  '</svg>'
