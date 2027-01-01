// Loaded by Deezer's main process before its first window opens.
const { app, ipcMain, shell } = require('electron')
const code = require('./renderer.cjs')()
const icon = process.platform === 'linux' ? require('./appicon.cjs') : null
const spicy = require('./spicy.cjs')
const identify = require('./verification.cjs')
const exclusive = require('./exclusive.cjs')
const fieldMenu = require('./fieldmenu.cjs')
const update = require('./update.cjs')
const broadcast = require('./broadcast.cjs')
require('./window.cjs')

exclusive.listen(ipcMain)

app.on('web-contents-created', (_event, contents) => {
  // On Windows, Deezer's own title bar is the window, with the page in a view below.
  if (!['window', 'browserView'].includes(contents.getType())) return
  identify(contents.session, app.userAgentFallback)
  exclusive.attach(contents.session)
  fieldMenu.attach(contents)

  let quiet
  let stopUpdates
  let stopBroadcast
  const stop = () => {
    quiet?.()
    quiet = null
    stopUpdates?.()
    stopUpdates = null
    stopBroadcast?.()
    stopBroadcast = null
  }

  contents.on('did-start-navigation', (_e, _url, inPage, main) => {
    if (main && !inPage) stop()
  })
  contents.once('destroyed', stop)

  contents.on('did-finish-load', async () => {
    stop()
    if (contents.isDestroyed() || !contents.getURL().startsWith('https://www.deezer.com/')) return

    try {
      const prefs = contents.getLastWebPreferences()
      if (prefs.nodeIntegration || !prefs.contextIsolation) return

      await require('./providers.cjs')
        .attach(contents)
        .catch(() => console.warn('Verse provider file unavailable.'))

      // Tells the page that spicy.cjs will say whether there is a server key.
      if (process.platform === 'linux') {
        await contents.executeJavaScript("if(location.origin==='https://www.deezer.com')window.verseSpicyServer=true")
      }
      if (exclusive.available()) {
        await contents.executeJavaScript("if(location.origin==='https://www.deezer.com')window.verseExclusive=true")
      }

      await contents.executeJavaScript(code)
      icon?.watch(contents)

      await require('./mods.cjs')
        .attach(contents)
        .catch(() => console.warn('Verse could not load community mods.'))
    } catch {
      console.warn('Verse could not initialize. Check Deezer Desktop compatibility.')
      return
    }

    const run = (js) => contents.executeJavaScript("location.origin==='https://www.deezer.com' ? (" + js + ') : null')

    if (process.platform === 'linux') quiet = spicy.attach(contents, run)
    stopUpdates = update.attach({ app, contents, run })
    stopBroadcast = broadcast.attach({ contents, run, shell })
  })
})
