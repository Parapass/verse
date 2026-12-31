// Listening time (tweak `listening`): times what is played here, keeps the totals of
// play-stats.js on this device only, and shows them on the user's own profile.
import { on } from './core/app.js'
import { config } from './core/config.js'
import { gateway } from './core/gateway.js'
import { mountModule } from './core/modules.js'
import { factGrid, factList, watchProfile } from './own-profile.js'
import { merge, newStats, readHistory, readStats, record, statFacts } from './play-stats.js'
import { watchPlays } from './plays.js'

const PAGE = 1000
const MAX_PAGES = 20
const FIRST_SYNC = 20000
const SYNC_EVERY = 3 * 3600000
const SAVE_EVERY = 30000

/** `changed` runs when there are new totals. Returns { stats, stop }: `stats(user)` has
 *  the saved totals of that account at once, without asking Deezer. */
function startListening(changed) {
  let stopped = false
  let key = ''
  let stats = null
  /** The play going on. It is in stats.open too, once there are stats. */
  let play = null
  let syncing = false

  const save = () => {
    if (!key) return
    try {
      localStorage.setItem(key, JSON.stringify(stats))
    } catch {
      // Storage full. The totals go on until Deezer is closed.
    }
  }
  const end = () => {
    play = null
    save()
  }

  function heard(id, seconds) {
    if (play?.id !== id) {
      play = { id, start: Date.now(), seconds: 0 }
      if (stats) record(stats, play)
    }
    play.seconds = Math.round((play.seconds + seconds) * 1000) / 1000
  }

  /** Load what was saved for this account. */
  function open(user) {
    if (stats || stopped || !(Number(user) > 0)) return
    key = 'verse.listening.' + user
    stats = readStats(localStorage.getItem(key)) || newStats(Date.now())
    if (play) record(stats, play)
  }

  async function history() {
    let songs = []
    for (let page = 0; page < MAX_PAGES; page++) {
      const { data = [], total } = await gateway('user.getSongsHistory', { nb: PAGE, start: page * PAGE })
      songs = songs.concat(data)
      const known = readHistory(songs, Date.now())
      if (!known.length || !data.length || songs.length >= total) return known
      // Older ones have been counted.
      if (!stats.undated && known.at(-1).at <= stats.until) return known
    }
    return readHistory(songs, Date.now())
  }

  async function sync() {
    if (syncing || stopped) return
    syncing = true
    try {
      if (!stats) open((await gateway('deezer.getUserData', {})).USER?.USER_ID)
      if (stats) changed()
      const found = stats ? await history() : []
      if (stopped || !stats) return
      merge(stats, found, play ? play.start - 60000 : Date.now())
      save()
      changed()
    } catch {
      // Offline, or signed out. What is timed here counts all the same.
    } finally {
      syncing = false
    }
  }

  const off = watchPlays(heard, end)
  window.addEventListener('pagehide', save)
  const timers = [setTimeout(sync, FIRST_SYNC), setInterval(sync, SYNC_EVERY), setInterval(save, SAVE_EVERY)]

  return {
    stats(user) {
      open(user)
      return stats
    },
    stop() {
      save()
      stopped = true
      off()
      window.removeEventListener('pagehide', save)
      timers.forEach(clearTimeout)
    },
  }
}

mountModule('listening', () => {
  function clear() {
    for (const ours of document.querySelectorAll('.verse-listening')) ours.remove()
  }

  function show(header, account) {
    const facts = statFacts(listening.stats(account.USER.USER_ID), config.listening)
    // Only when there is something new, as this runs again for every change of the page.
    const version = JSON.stringify(facts)
    const old = header.querySelector('.verse-listening')
    if (old?.dataset.version === version) return
    const list = factList('verse-listening', facts)
    list.dataset.version = version
    if (old) old.replaceWith(list)
    else factGrid(header).append(list)
  }

  const listening = startListening(() => profile.sync())
  const profile = watchProfile(show, clear)
  const off = on('config', () => profile.sync())

  return () => {
    off()
    profile.stop()
    listening.stop()
    clear()
  }
})
