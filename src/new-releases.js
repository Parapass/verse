// New releases by followed artists, in Deezer's notifications (module
// `bell`). Deezer tells about them late. Around midnight on the Line Islands,
// and midnight and noon in New York, Verse asks for the newest albums of all
// followed artists every minute, and adds what is new to the bell in the top bar.
import { findPart } from './core/deezer-parts.js'
import { gateway } from './core/gateway.js'
import { mountModule } from './core/modules.js'
import { NEWEST, findNew, isRecent, isReleaseTime, remember } from './release-watch.js'

const API = 'https://pipe.deezer.com/api'
const MINUTE = 60000
const HOUR = 60 * MINUTE
// Outside those times, after a start or sleep, for what was missed.
const CATCH_UP = 3 * HOUR
// Deezer allows a request about 190 artists' worth of this.
const ARTISTS_AT_ONCE = 40
const KEPT_DAYS = 14
const OURS = 'verse-'

// ----------------------------------------------------------------- the store

// { version, user, seen: { artist: [album, …] }, found: [{ id, title, artist, picture, at, read }] }
const STORAGE = 'verse.newReleases'
// Version 1 took all of an artist's first list as seen, even that day's albums.
const VERSION = 2
function readStore() {
  try {
    const { version, user, seen, found } = JSON.parse(localStorage.getItem(STORAGE))
    if (seen && Array.isArray(found)) return { version: VERSION, user, seen: version === VERSION ? seen : {}, found }
  } catch {}
  return { version: VERSION, user: '', seen: {}, found: [] }
}
const save = (store) => {
  try {
    localStorage.setItem(STORAGE, JSON.stringify(store))
  } catch {}
}

// ------------------------------------------------------------------ the bell

let bell = null
/** Deezer's own store of notifications, its events and how it gets a token for
 *  the user, or null before they have loaded. */
function findBell() {
  if (bell) return bell
  const user = findPart('markNotificationAsRead:', ({ A }) => A?.addNotification && A.data)?.A
  const events = findPart('"EVENT.LIVE.notificationRead"', ({ A }) => A?.trigger && A.live)?.A
  const isToken = (part) => typeof part === 'function' && /loginWithArl/.test(part)
  const tokens = findPart('.loginWithArl()', (part) => Object.values(part).some(isToken))
  const getToken = tokens && Object.values(tokens).find(isToken)
  return user && events && getToken ? (bell = { user, events, getToken }) : null
}

const isOurs = (notification) => String(notification.NOTIFICATION_ID).startsWith(OURS)

function show({ id, title, artist, picture, at, read }) {
  const { user } = bell
  const shown = user.data.NOTIFICATIONS || []
  const isShown = (one) => one.MEDIA_TYPE === 'album' && String(one.MEDIA_ID) === id
  if (shown.some(isShown)) return

  const when = new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  user.addNotification({
    id: OURS + id,
    url: '/album/' + id,
    read: read ? 1 : 0,
    date: Math.round(at / 1000),
    title,
    subtitle: 'New release by ' + artist,
    footer: when,
    picture: { cover_type: 'cover', media_type: 'album', media_id: Number(id), md5: picture },
  })
  // The list asks for more until it has this many.
  user.data.TOTAL_NOTIFICATIONS = (user.data.TOTAL_NOTIFICATIONS || 0) + 1
}

function hideOurs() {
  const { user, events } = bell
  const all = user.data.NOTIFICATIONS || []
  const others = all.filter((one) => !isOurs(one))
  user.data.TOTAL_NOTIFICATIONS -= all.length - others.length
  user.data.NOTIFICATIONS = others
  events.trigger(events.live.notificationRead)
}

// ----------------------------------------------------------- asking Deezer

async function followedArtists(user) {
  const page = await gateway('deezer.pageProfile', { user_id: user, tab: 'artists', nb: 10000 })
  const artists = page?.TAB?.artists?.data
  if (!Array.isArray(artists)) throw Error('No list of artists')
  return artists.map((artist) => String(artist.ART_ID)).filter((id) => /^\d+$/.test(id))
}

/** The newest albums of these artists: { artist: [{ id, date }, …] }. Asked as the user,
 *  because albums come out by country, and a visitor's is that of the
 *  connection, not of the account. */
async function newestAlbums(artists) {
  const ask = (id) =>
    `a${id}: artist(artistId: "${id}") { albums(first: ${NEWEST}, order: RELEASE_DATE) { edges { node { id releaseDate } } } }`
  const response = await fetch(API, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await bell.getToken(true)) },
    body: JSON.stringify({ query: `{ ${artists.map(ask).join(' ')} }` }),
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw Error('Deezer did not answer')
  const { data } = await response.json()

  const lists = {}
  for (const [name, artist] of Object.entries(data || {})) {
    // An artist without an answer keeps what is known.
    const albums = artist?.albums?.edges.map(({ node }) => node).filter(Boolean)
    if (albums) lists[name.slice(1)] = albums.map((album) => ({ id: String(album.id), date: album.releaseDate }))
  }
  return lists
}

// ----------------------------------------------------------------- the module

mountModule('bell', () => {
  let stopped = false
  let timer
  let lastCheck = 0
  let artists = []
  let artistsAt = 0
  let markAsRead

  async function lookAt(ids) {
    const lists = await newestAlbums(ids)
    const failed = []
    const albums = []
    for (const id of findNew(lists, readStore().seen, Date.now())) {
      try {
        const album = await gateway('album.getData', { alb_id: id })
        if (String(album?.ALB_ID) !== id) throw Error('Another album')
        if (isRecent(album, Date.now())) albums.push(album)
      } catch {
        // Asked for again next time.
        failed.push(id)
      }
    }
    if (stopped) return

    const store = readStore()
    store.seen = remember(lists, store.seen, failed)
    for (const album of albums) {
      const id = String(album.ALB_ID)
      if (store.found.some((one) => one.id === id)) continue
      const version = album.VERSION ? ' ' + album.VERSION : ''
      const one = {
        id,
        title: album.ALB_TITLE + version,
        artist: album.ART_NAME,
        picture: album.ALB_PICTURE,
        at: Date.now(),
        read: false,
      }
      store.found.push(one)
      show(one)
    }
    save(store)
  }

  async function check() {
    if (!artistsAt || Date.now() - artistsAt > 10 * MINUTE) {
      const { USER } = await gateway('deezer.getUserData', {})
      const user = String(USER.USER_ID)
      const store = readStore()
      if (store.user !== user) save({ ...store, user, found: [] })
      artists = await followedArtists(user)
      artistsAt = Date.now()
    }
    for (let i = 0; i < artists.length && !stopped; i += ARTISTS_AT_ONCE) {
      await lookAt(artists.slice(i, i + ARTISTS_AT_ONCE))
    }
    lastCheck = Date.now()
  }

  /** Put back what was found earlier: Deezer's list is new at each start. */
  function begin() {
    const { user, events } = bell
    const store = readStore()
    store.found = store.found.filter((one) => one.at > Date.now() - KEPT_DAYS * 24 * HOUR)
    save(store)
    store.found.forEach(show)

    // Deezer would tell its server, which does not know ours.
    markAsRead = user.markNotificationAsRead
    user.markNotificationAsRead = function (id) {
      if (!String(id).startsWith(OURS)) return markAsRead.call(this, id)
      const now = readStore()
      for (const one of now.found) if (OURS + one.id === id) one.read = true
      save(now)
      for (const one of user.data.NOTIFICATIONS) if (one.NOTIFICATION_ID === id) one.READ = 1
      events.trigger(events.live.notificationRead, id)
    }
  }

  async function tick() {
    try {
      if (!markAsRead && findBell()?.user.isLoaded) begin()
      if (markAsRead && (isReleaseTime(Date.now()) || Date.now() - lastCheck > CATCH_UP)) await check()
    } catch {
      // The next one tries again.
    }
    if (stopped) return
    // Just after each full minute, or soon while Deezer is still loading.
    const wait = markAsRead ? MINUTE - (Date.now() % MINUTE) + 1000 : 3000
    timer = setTimeout(tick, wait)
  }
  tick()

  return () => {
    stopped = true
    clearTimeout(timer)
    if (!markAsRead) return
    bell.user.markNotificationAsRead = markAsRead
    hideOurs()
  }
})
