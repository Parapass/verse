// Times what is played here and keeps the totals of play-stats.js for the
// profile, on this device only.
import { withAudioElement } from './audio-element.js'
import { currentSong, on, track } from './core/app.js'
import { gateway } from './core/gateway.js'
import { merge, newStats, readHistory, record } from './play-stats.js'

const PAGE = 1000
const MAX_PAGES = 20
const FIRST_SYNC = 20000
const SYNC_EVERY = 3 * 3600000
const SAVE_EVERY = 30000

/** `changed` runs when there are new totals. Returns { stats, stop }: `stats()` is
 *  null until the account is known. */
export function startListening(changed) {
  let stopped = false
  let key = ''
  let stats = null
  /** The play going on. It is in stats.open too, once there are stats. */
  let play = null
  let position = 0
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

  function listen({ currentTarget: element }) {
    if (stopped) return
    const { currentTime, duration } = element
    const passed = currentTime - position
    position = currentTime
    // On repeat, the song starts again without being another one.
    if (passed < 0 && currentTime < 5 && currentTime - passed > duration - 5) end()
    // Anything else is a jump.
    if (element.paused || passed <= 0 || passed > 2) return
    const id = String(currentSong().SNG_ID || '')
    if (!/^-?\d+$/.test(id) || id !== String(track.id)) return
    if (play?.id !== id) {
      play = { id, start: Date.now(), seconds: 0 }
      if (stats) record(stats, play)
    }
    play.seconds = Math.round((play.seconds + passed) * 1000) / 1000
  }

  async function open() {
    const { USER } = await gateway('deezer.getUserData', {})
    if (stopped || !(Number(USER?.USER_ID) > 0)) return
    key = 'verse.listening.' + USER.USER_ID
    try {
      stats = JSON.parse(localStorage.getItem(key))
    } catch {}
    if (!Array.isArray(stats?.open)) stats = newStats(Date.now())
    if (play) record(stats, play)
  }

  async function history() {
    let songs = []
    for (let page = 0; page < MAX_PAGES; page++) {
      const { data = [], total } = await gateway('user.getSongsHistory', { nb: PAGE, start: page * PAGE })
      songs = songs.concat(data)
      const known = readHistory(songs, Date.now())
      // Older ones have been counted.
      if (!known.length || !data.length || songs.length >= total || known.at(-1).at <= stats.until) return known
    }
    return readHistory(songs, Date.now())
  }

  async function sync() {
    if (syncing || stopped) return
    syncing = true
    try {
      if (!stats) await open()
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

  withAudioElement((element) => element.addEventListener('timeupdate', listen))
  const off = on('track', end)
  window.addEventListener('pagehide', save)
  const timers = [setTimeout(sync, FIRST_SYNC), setInterval(sync, SYNC_EVERY), setInterval(save, SAVE_EVERY)]

  return {
    stats: () => stats,
    sync,
    stop() {
      save()
      stopped = true
      off()
      window.removeEventListener('pagehide', save)
      timers.forEach(clearTimeout)
    },
  }
}
