// Deezer keeps its window hidden until deezer.com has loaded, which takes
// seconds. On Linux show it at once instead, dark, and maximized if it was.
// Deezer's own later show() and maximize() then change nothing.
const fs = require('node:fs')
const path = require('node:path')
const { app } = require('electron')
const inTray = process.argv.includes('--start-in-tray') || process.env.DZ_START_IN_TRAY === 'yes'
let done = process.platform !== 'linux' || inTray
app.on('browser-window-created', (_event, win) => {
  if (done || win.getTitle() !== 'Deezer Desktop') return
  done = true
  win.setBackgroundColor('#000')
  try {
    const file = path.join(app.getPath('home'), '.config/deezer-desktop/settings.json')
    if (JSON.parse(fs.readFileSync(file, 'utf8')).windowState?.isMaximized) win.maximize()
  } catch {}
  win.show()
})
