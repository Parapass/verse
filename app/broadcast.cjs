// What is playing, from the page (src/broadcast.js) to the scrobbler and to Discord. The
// page is asked every second, and told what to show in its settings.
const path = require('node:path')
const { createDiscord } = require('./discord.cjs')
const keys = require('./keys.cjs')
const { configDir } = require('./paths.cjs')
const { createScrobbler } = require('./scrobble.cjs')

const EVERY = 1000

let scrobbler = null
let discord = null
/** Goes up with every change of what the settings show. */
let version = 0
const changed = () => version++

/** `run` runs code in the page. */
function attach({ contents, run, shell }) {
  const { lastfm, discord: id } = keys()
  scrobbler ??= createScrobbler({
    file: path.join(configDir(), 'scrobbling.json'),
    keys: { lastfm },
    open: (url) => shell.openExternal(url),
    changed,
  })
  let busy = false
  let told = -1
  let started = false

  const timer = setInterval(async () => {
    if (busy || contents.isDestroyed()) return
    busy = true
    try {
      const page = await run('window.verseBroadcast?.()')
      if (!page) return
      const { scrobble, share, song, position, events } = page

      if (scrobble && !started) {
        started = true
        scrobbler.flush()
      }
      for (const { type, song, at, service } of Array.isArray(events) ? events : []) {
        if (type === 'playing') scrobbler.playing(song)
        else if (type === 'played') scrobbler.played(song, at)
        else if (!Object.hasOwn(scrobbler.services, String(service))) continue
        else if (type === 'connect') scrobbler.connect(service)
        else if (type === 'disconnect') scrobbler.disconnect(service)
      }

      if (share && id) {
        discord ??= createDiscord({ id, changed })
        discord.show(song || null, Number(position) || 0)
      } else if (discord) {
        discord.stop()
        discord = null
      }

      if (told === version) return
      told = version
      const state = { services: scrobbler.state(), discord: { available: !!id, connected: !!discord?.connected } }
      await run(`window.verseBroadcastState?.(${JSON.stringify(state)})`)
    } catch {
    } finally {
      busy = false
    }
  }, EVERY)

  return () => {
    clearInterval(timer)
    // Another page is loading: the next song says so itself.
    discord?.show(null)
  }
}

module.exports = { attach }
