// Linux app icon (Appearance → App icon): the taskbar shows the shortcut's
// icon, which icon.cjs points at the chosen colour. Deezer's tray icon is
// overridden with DZ_TRAY_ICON at startup; for later changes Verse keeps the
// tray, caught on a method Deezer calls right after creating it.
const path = require('node:path')
const { app, Tray } = require('electron')
const icon = require('./icon.cjs')
const own = !!process.env.DZ_TRAY_ICON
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
    if (tray && !tray.isDestroyed() && !own)
      tray.setImage(icon.trayIcon(next) || path.join(app.getAppPath(), 'resources', 'linux', 'systray-48.png'))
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
