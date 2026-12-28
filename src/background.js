// The Kawarp background: the cover as a slowly warping, blurred WebGL picture.
// It only runs while a view is open with that background chosen, and renders
// at half resolution since the output is blurred anyway.
import { on, track, view } from './core/app.js'
import { config } from './core/config.js'
import { enabled } from './core/modules.js'
import { $ } from './core/shell.js'

const warpCanvas = $('#warp')
const WARP_RESOLUTION = 0.5
let warp = null
let warpArt = ''

function sizeWarp() {
  if (!warp) return
  const { width, height } = warpCanvas.getBoundingClientRect()
  const w = Math.max(1, Math.round(width * WARP_RESOLUTION))
  const h = Math.max(1, Math.round(height * WARP_RESOLUTION))
  if (warpCanvas.width === w && warpCanvas.height === h) return
  warpCanvas.width = w
  warpCanvas.height = h
  warp.resize()
}

function syncWarp() {
  if (!view || !enabled.lyrics || config.bg !== 'Kawarp') {
    warp?.stop()
    return
  }
  if (!warp) {
    try {
      warp = new Kawarp(warpCanvas, { saturation: 1.4 })
    } catch (error) {
      console.warn('Verse: Kawarp unavailable', error)
      return
    }
    new ResizeObserver(sizeWarp).observe(warpCanvas)
  }
  warp.animationSpeed = config.motion ? 1 : 0
  sizeWarp()
  if (track.art && track.art !== warpArt) {
    warpArt = track.art
    warp.loadImage(track.art).catch(() => (warpArt = ''))
  }
  warp.start()
}

for (const event of ['config', 'view', 'art']) on(event, syncWarp)
