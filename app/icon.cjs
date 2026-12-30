// App icon: draws Deezer's heart logo in a chosen colour on a transparent
// background, installs it as the launcher's icon (which the taskbar uses) and
// as the tray icon. Pure Node, so install.sh can run it too:
//   node icon.cjs Green
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const zlib = require('node:zlib')
const { spawn } = require('node:child_process')

/** Colours offered in Verse settings. `Original` is Deezer's stock icon. */
const COLORS = {
  Purple: '#a238ff',
  Green: '#1ed760',
  AppleMusic: '#fa243c',
  YouTube: '#ff0000',
  SoundCloud: '#ff5500',
  AmazonMusic: '#25d1da',
  Shazam: '#0088ff',
  Discord: '#5865f2',
  Genius: '#ffff64',
  White: '#ffffff',
  Yellow: '#ffd60a',
  Orange: '#ff8c1a',
  Red: '#ff4545',
  Pink: '#ff6eb4',
  Blue: '#3d8bff',
  Mint: '#5ee6b0',
  Lavender: '#c19dff',
  Gold: '#d4af37',
}
const ORIGINAL = 'Original'
// A full path, so the icon theme cannot swap it (Papirus draws its own
// Deezer icon on a grey circle).
const STOCK_ICON = '/usr/share/icons/hicolor/256x256/apps/deezer-desktop.png'
// Icon themes look names up loosely: a missing `deezer-verse-green` falls
// back to the theme's `deezer`. Verse's names share no prefix with anything a
// theme ships.
const PREFIX = 'verseheart-'
const SIZES = [16, 22, 24, 32, 48, 64, 128, 256]
const DATA = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share')
const ICONS = path.join(DATA, 'icons/hicolor')
const DESKTOP = path.join(DATA, 'applications/deezer-desktop.desktop')

// The logo is nine vertical ellipses, mirrored about x = 256, measured from
// Deezer's 512 px icon: [centre x, centre y, radius x, radius y].
const HALF = [
  [84, 183, 11, 42],
  [118, 192.5, 19, 94.5],
  [156.5, 208, 30, 135],
  [204, 243, 26, 147],
]
const BARS = [...HALF, [256, 292, 38, 146], ...HALF.map(([x, y, rx, ry]) => [512 - x, y, rx, ry])]
const BOUNDS = { x: 73, y: 73, size: 366 }

const iconName = (color) => PREFIX + color.toLowerCase()
const iconFile = (color, size) => path.join(ICONS, `${size}x${size}`, 'apps', iconName(color) + '.png')
/** What the launcher names. A full path here too: a desktop that is running does
 *  not look into icon folders that were only made with the first colour. */
const launcherIcon = (color) => (color in COLORS ? iconFile(color, 256) : STOCK_ICON)

/** RGBA pixels of the logo, anti-aliased with 4×4 samples a pixel. */
function draw(size, hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const scale = (size * 0.92) / BOUNDS.size
  const offset = (size - BOUNDS.size * scale) / 2
  const pixels = Buffer.alloc(size * size * 4)
  const N = 4
  const inside = (x, y) => {
    for (const [cx, cy, rx, ry] of BARS) {
      const dx = (x - cx) / rx
      const dy = (y - cy) / ry
      if (dx * dx + dy * dy <= 1) return true
    }
    return false
  }
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let hits = 0
      for (let sy = 0; sy < N; sy++) {
        const y = BOUNDS.y + (py + (sy + 0.5) / N - offset) / scale
        for (let sx = 0; sx < N; sx++) {
          if (inside(BOUNDS.x + (px + (sx + 0.5) / N - offset) / scale, y)) hits++
        }
      }
      if (!hits) continue
      const i = (py * size + px) * 4
      pixels[i] = r
      pixels[i + 1] = g
      pixels[i + 2] = b
      pixels[i + 3] = Math.round((255 * hits) / (N * N))
    }
  }
  return pixels
}

function png(size, pixels) {
  const chunk = (type, data) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length)
    head.write(type, 4, 'latin1')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])))
    return Buffer.concat([head, data, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header.set([8, 6, 0, 0, 0], 8) // 8-bit RGBA
  const rows = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) pixels.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** The colour the launcher uses now, read from its Icon= line. */
function current() {
  try {
    const name = fs
      .readFileSync(DESKTOP, 'utf8')
      .match(/^Icon=(?:.*\/)?(?:verseheart|deezer-verse)-(\w+?)(?:\.png)?$/m)?.[1]
    return Object.keys(COLORS).find((color) => color.toLowerCase() === name) || ORIGINAL
  } catch {
    return ORIGINAL
  }
}

/** Icon for Deezer's tray, or null for Deezer's own. */
const trayIcon = (color) => (color in COLORS && fs.existsSync(iconFile(color, 48)) ? iconFile(color, 48) : null)

/** The same, larger, for its window. */
const windowIcon = (color) => iconFile(color, 256)
const isOurs = (file) => /^verseheart-\w+\.png$/.test(path.basename(file))

/** Draw `color`'s icons (once), remove other colours, and point Verse's
 *  launcher at them. Only touches a launcher Verse wrote (install.sh's
 *  X-Verse or the Verse CLI's X-VerseCLI). */
function install(color) {
  if (color !== ORIGINAL && !(color in COLORS)) return false
  for (const size of SIZES) {
    const dir = path.join(ICONS, `${size}x${size}`, 'apps')
    if (color in COLORS && !fs.existsSync(iconFile(color, size))) {
      fs.mkdirSync(dir, { recursive: true })
      const temp = iconFile(color, size) + '.tmp'
      fs.writeFileSync(temp, png(size, draw(size, COLORS[color])))
      fs.renameSync(temp, iconFile(color, size))
    }
    for (const file of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      if (/^(verseheart|deezer-verse)-\w+\.png$/.test(file) && file !== iconName(color) + '.png')
        fs.unlinkSync(path.join(dir, file))
    }
  }
  let desktop
  try {
    desktop = fs.readFileSync(DESKTOP, 'utf8')
  } catch {
    return true
  }
  if (!/^X-Verse(?:CLI)?=true$/m.test(desktop)) return true
  const next = desktop.replace(/^Icon=.*$/m, () => 'Icon=' + launcherIcon(color))
  if (next !== desktop) {
    fs.writeFileSync(DESKTOP + '.tmp', next)
    fs.renameSync(DESKTOP + '.tmp', DESKTOP)
    // Ask KDE to notice the new icon now rather than at next login.
    for (const tool of ['kbuildsycoca6', 'kbuildsycoca5']) {
      const child = spawn(tool, [], { stdio: 'ignore', detached: true })
      child.on('error', () => {})
      child.unref()
    }
  }
  return true
}

/** install() in a child process, so drawing never blocks the app. */
function installInBackground(color, done) {
  const child = spawn(process.execPath, [__filename, color], {
    stdio: 'ignore',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  })
  child.on('error', () => done(false))
  child.on('exit', (code) => done(code === 0))
}

module.exports = { COLORS, ORIGINAL, current, installInBackground, isOurs, trayIcon, windowIcon }

if (require.main === module) {
  // The installer passes the name from an icon file, which is lower case.
  const wanted = (process.argv[2] || current()).toLowerCase()
  const color = [...Object.keys(COLORS), ORIGINAL].find((name) => name.toLowerCase() === wanted)
  if (!install(color)) {
    console.error('Unknown colour. Choose one of: ' + [...Object.keys(COLORS), ORIGINAL].join(', '))
    process.exit(1)
  }
}
