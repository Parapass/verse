// Linux app icon (Appearance → App icon): the taskbar shows the shortcut's
// icon, which icon.cjs points at the chosen colour. Deezer's tray icon is
// overridden with DZ_TRAY_ICON at startup, and its window has the same one, which
// Wayland shows in the taskbar. For later changes Verse sets the window's icon and
// keeps the tray, caught on a method Deezer calls right after creating it.
const path = require('node:path')
const { app, BrowserWindow, Tray } = require('electron')
const icon = require('./icon.cjs')
// The user's own, not Verse's from before Deezer restarted itself.
const own = !!process.env.DZ_TRAY_ICON && !icon.isOurs(process.env.DZ_TRAY_ICON)
if (!own) delete process.env.DZ_TRAY_ICON
let color = icon.current()
let pending = false
let tray = null
if (!own && icon.trayIcon(color)) process.env.DZ_TRAY_ICON = icon.trayIcon(color)
const ignoreDoubleClick = Tray.prototype.setIgnoreDoubleClickEvents
Tray.prototype.setIgnoreDoubleClickEvents = function (...args) {
  tray = this
  return ignoreDoubleClick.apply(this, args)
}
function set(next) {
  if (next === color || pending || !(next in icon.COLORS || next === icon.ORIGINAL)) return
  pending = true
  icon.installInBackground(next, (ok) => {
    pending = false
    if (!ok) return
    color = next
    if (own) return
    const file = icon.trayIcon(next)
    // For windows and a tray that Deezer makes later.
    if (file) process.env.DZ_TRAY_ICON = file
    else delete process.env.DZ_TRAY_ICON
    const image = file || path.join(app.getAppPath(), 'resources', 'linux', 'systray-48.png')
    if (tray && !tray.isDestroyed()) tray.setImage(image)
    for (const window of BrowserWindow.getAllWindows()) window.setIcon(file ? icon.windowIcon(next) : image)
  })
}
function watch(contents) {
  const timer = setInterval(async () => {
    if (contents.isDestroyed()) return stop()
    try {
      const next = await contents.executeJavaScript(
        "location.origin==='https://www.deezer.com' ? window.verseAppIcon?.() : null",
      )
      if (typeof next === 'string') set(next)
    } catch {}
  }, 1500)
  const stop = () => {
    clearInterval(timer)
    contents.removeListener('did-start-navigation', navigate)
    contents.removeListener('destroyed', stop)
  }
  function navigate(_event, _url, inPage, main) {
    if (main && !inPage) stop()
  }
  contents.on('did-start-navigation', navigate)
  contents.once('destroyed', stop)
}
module.exports = { watch }
