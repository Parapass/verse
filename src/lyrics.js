// Synced lyrics (module `lyrics`): which to show for the current song, and
// the card they are shown in. shared/lyrics-view.js draws them.
import { createLyricsCache, cachedLrcRed, lyricsDue, lyricsVerdict } from '../shared/cache.js'
import { creditedPeople, drawPerson } from '../shared/credits.js'
import { createLyricsView } from '../shared/lyrics-view.js'
import { REDRAWS, SOURCE_NAMES, localLyrics } from '../shared/settings.js'
import { sourceKind, sourcesFor } from '../shared/sources.js'
import { createTranslations, withLrcRed } from '../shared/translations.js'
import { clamp, h, stored } from '../shared/util.js'
import { playbackTime, resetClock, shiftAt } from './clock.js'
import { currentSong, emit, on, player, songKey, songOffset, track, view } from './core/app.js'
import { config } from './core/config.js'
import { enabled, mountModule } from './core/modules.js'
import { $ } from './core/shell.js'
import { createPacer } from './frame-rate.js'
import {
  clientKey,
  dropClient,
  fetchLrcRed,
  fetchLyrics,
  findSpotifyId,
  hasServerKey,
  sharedDeezerLyrics,
  showChallengesIn,
  validKey,
} from './lookup.js'

const lyricsBox = $('#lines')
const offsetSeconds = () => (config.offset + songOffset) / 1000

const lyricsView = createLyricsView({
  box: lyricsBox,
  resumeButton: $('#resume'),
  config,
  seek: seekTo,
  duration: () => track.duration,
  credits: (data) => {
    if (!isBelow(data)) return []
    const label = h('p', { class: 'writers source', ondblclick: copyCommand })
    nameSource(label, data)
    const made = { Uploader: 'Uploaded by: ', Maker: 'Made by: ' }
    const people = data.source === 'local' ? [] : creditedPeople(data.credits)
    return [label, ...people.map((person) => h('p', { class: 'writers' }, made[person.role], personLink(person)))]
  },
  changed: () => restartFrames(),
  empty: () => (track.id && !pendingId ? [h('button', { textContent: 'Retry', onclick: () => loadLyrics(true) })] : []),
})
export const resumeFollowing = lyricsView.resume

function seekTo(row) {
  const control = player()?.control
  if (!config.seek || !track.duration || !control?.canSeek?.()) return
  lyricsView.resume()
  // Deezer seeks to the fraction given of its track's length less a
  // second, so aim with that length to land on the line.
  const length = Number(player()?.getDuration?.()) || track.duration
  control.seek(clamp((row.start - offsetSeconds() - shiftAt(row.start)) / Math.max(1, length - 1), 0, 1))
}

// --------------------------------------------------------------- the card

/** The last lyrics shown, to redraw when a display option changes. */
let lastLyrics = null
/** The song they are for. */
let lyricsOf = ''
/** The playing song's ID on Spotify, once it came with the lyrics. */
export const spotifyId = () => (lyricsOf && lyricsOf === track.id && lastLyrics?.spotify) || ''

function render(data = {}, keep = false) {
  lastLyrics = data
  lyricsOf = track.id
  renderCredits(data)
  renderSource(data)
  // Imported lyrics come first, so they have to go before anything is fetched.
  const isLocal = data.source === 'local'
  $('#refetch').hidden = !track.id || isLocal
  $('#remove').hidden = !track.id || !isLocal
  lyricsView.draw(data, keep)
  lyricsBox.classList.toggle('plain', !lyricsView.count)
  emit('lyrics', data)
}

function renderCredits(data) {
  const box = $('#credits')
  box.replaceChildren()
  if (!track.artist) return
  const credit = (role, name) => {
    if (name) box.append(h('div', {}, h('strong', { textContent: name }), h('small', { textContent: role })))
  }
  box.append(h('b', { textContent: 'Credits' }))
  credit('Performed by', track.artists || track.artist)
  if (data.writers?.length) credit('Written by', data.writers.join(', '))
  else credit('Album', track.album)
}

const personLink = (person) =>
  h('a', { href: person.url, target: '_blank', rel: 'noopener noreferrer' }, ...drawPerson(person))

/** How long the source and the people behind a sync each show when they take turns. */
const TURN = 4000
let turning = 0
function takeTurns() {
  for (const label of [$('#source'), $('#fullSource')]) {
    // While pointed at, the style sheet shows the people either way.
    if (label.offsetWidth) label.classList.toggle('people')
  }
}

// After pointing at it, the source is back for a full turn.
for (const label of [$('#source'), $('#fullSource')]) {
  label.onpointerleave = () => {
    if (!label.matches('.turns')) return
    label.classList.remove('people')
    clearInterval(turning)
    turning = setInterval(takeTurns, TURN)
  }
}

const isKnown = ({ source, spotify, rows }) => !!(source || (spotify && rows?.length))
/** Whether the source and the people go after the songwriters. Without lyrics there is
 *  nothing to go below. */
const isBelow = (data) => config.makers === 'Below' && isKnown(data) && !!(data.rows?.length || data.lines?.length)
/** Fills the label below the lyrics. */
const nameSource = (label, data) => nameLabel(label, data, 'Source: ')
function nameLabel(label, { source, spotify, rows, lines }, before = '') {
  const isLocal = source === 'local'
  label.title = isLocal ? '' : `${spotify ? `Spotify ID ${spotify} · ` : ''}Double-click to copy /get-ttml`
  label.textContent = before + (isLocal ? 'Local TTML' : SOURCE_NAMES[source] || source || 'Unknown source')
  if (!isLocal && !rows?.length && lines?.length) label.append(' · Not synced')
}

/** The source of the lyrics shown, again after a message took its place. */
export const showSource = () => renderSource(lastLyrics || {})
function renderSource(data) {
  const shown = isKnown(data) && !isBelow(data)
  const people = shown && data.source !== 'local' ? creditedPeople(data.credits) : []
  const turns = people.length > 0 && config.makers === 'Alternating'
  const below = lyricsBox.querySelector('.source')
  if (below && isBelow(data)) nameSource(below, data)
  clearInterval(turning)
  if (turns) turning = setInterval(takeTurns, TURN)
  for (const label of [$('#source'), $('#fullSource')]) {
    label.classList.toggle('turns', turns)
    label.classList.remove('people')
    label.title = label.textContent = ''
    if (!shown) continue
    nameLabel(label, data)
    if (!people.length) continue
    const names = people.flatMap((person) => [` · ${person.role} `, personLink(person)])
    if (!turns) {
      label.append(...names)
      continue
    }
    names[0] = names[0].slice(3)
    label.replaceChildren(h('span', {}, ...label.childNodes), h('span', {}, ...names))
  }
}

/** The Spotify ID became known for the lyrics that are on screen already. */
function addSpotify({ spotify }) {
  if (!spotify || !lastLyrics?.rows?.length || lastLyrics.source === 'local') return
  lastLyrics.spotify = spotify
  renderSource(lastLyrics)
}

// Double-clicking the lyrics' source copies "/get-ttml id:<Spotify ID>", after looking
// for the ID when it did not come with the lyrics.
async function copyCommand(event) {
  const label = event.currentTarget
  const lyrics = lastLyrics
  if (!lyrics || lyrics.source === 'local' || !label.textContent || event.target.closest('a')) return
  let { spotify } = lyrics
  if (!spotify) {
    label.textContent = 'Looking it up…'
    const { art, artists, ...query } = track
    spotify = await findSpotifyId({ ...query, isrc: query.isrc || songIsrc(query.id) }).catch(() => undefined)
    if (lastLyrics !== lyrics) return
    if (spotify) lyrics.spotify = spotify
  }
  let message = spotify === '' ? 'Not found on Spotify' : 'Could not look it up'
  if (spotify) {
    message = 'Copied!'
    await navigator.clipboard.writeText('/get-ttml id:' + spotify).catch(() => (message = 'Could not copy'))
  }
  label.textContent = message
  setTimeout(() => label.textContent === message && showSource(), 1500)
}
$('#source').ondblclick = $('#fullSource').ondblclick = copyCommand

// ------------------------------------------------------------ which lyrics

/** Bumped whenever a lookup's answer would be stale. */
let generation = 0

/** Lyrics lookup waiting for the module's timer (below), and its track id. */
let lyricsRequest = null
let pendingId = ''

/** The setting that the translations at hand were found with. */
let useDeezer = config.deezerTranslations
const lyricsCache = createLyricsCache(undefined, undefined, () => useDeezer)
const translations = createTranslations(fetchLrcRed, async (id) => (useDeezer ? sharedDeezerLyrics(id) : { rows: [] }))
/** The sources to use for the current song, best first. */
const sources = () => sourcesFor(config, localStorage.getItem(songKey('source')))
/** Those that the lyrics being looked up may come from. */
let order = []
/** The setting that the lyrics at hand were chosen with. */
const sourceSettings = () => config.sources + '/' + config.sourcesOff
let usedSources = sourceSettings()
/** The saved lyrics on screen while a newer sync is looked for. */
let checking = null

/** Show local TTML if imported, otherwise saved lyrics (unless `fresh`),
 *  otherwise or when those are old, queue a Spicy Lyrics lookup for the
 *  lyrics module (below) to fetch. */
export function loadLyrics(fresh = false) {
  const load = ++generation
  checking = null
  lyricsRequest = null
  pendingId = ''
  if (!enabled.lyrics) return
  if (!view && !fresh) {
    lyricsView.clear()
    lastLyrics = null
    return
  }
  if (!track.id) return render({ message: 'Play a song to see lyrics' })
  const local = localLyrics(stored(songKey('ttml'), null))
  if (local) return render(local)
  const { art, artists, ...query } = track
  const isrc = songIsrc(query.id)
  order = sources()
  // Lyrics of the Spotify track that the user linked, whatever their source.
  const link = localStorage.getItem(songKey('spotify')) || ''
  const spicy = order.some((kind) => kind !== 'deezer')
  const looking = { message: link || order[0] === 'spicy' ? 'Checking Spicy Lyrics…' : 'Looking for lyrics…' }
  const ask = () => {
    lyricsRequest = { ...query, fresh, order, spotify: link }
    translations.ask(isrc, String(query.id))
  }
  pendingId = query.id
  if (fresh) {
    translations.forget(isrc)
    ask()
    return render(looking)
  }
  lyricsCache.get(String(query.id)).then((saved) => {
    if (load !== generation || !enabled.lyrics) return
    const fits = saved && (saved.data.link || '') === link && (link || order.includes(sourceKind(saved.data)))
    if (!fits) {
      ask()
      return render(looking)
    }
    const due = lyricsDue(saved, spicy && (validKey(clientKey()) || hasServerKey()), Date.now(), link ? null : order)
    if (due) checking = { source: saved.data.source, text: JSON.stringify(saved.data.rows) }
    else pendingId = ''
    const red = cachedLrcRed(saved, useDeezer)
    if (red !== undefined && saved.isrc === isrc) translations.remember(isrc, red)
    showWithLrcRed(query.id, saved.data)
    if (!due) return
    if (saved.red !== undefined) translations.forget(isrc)
    ask()
  })
}

export const countSavedLyrics = () => lyricsCache.count()
/** Delete the saved lyrics of all songs, and look this one up again. */
export async function resetSavedLyrics() {
  const deleted = await lyricsCache.clear()
  if (!deleted) return false
  translations.clear()
  loadLyrics(true)
  return true
}

const songIsrc = (id) => {
  const song = currentSong()
  return String(song.SNG_ID) === String(id) ? String(song.ISRC || '').toUpperCase() : ''
}

const saveLrcRed = (id, isrc) =>
  translations.has(isrc) && lyricsCache.update(String(id), { isrc, red: translations.get(isrc) })

/** Lyrics with translations and songwriters from lrc.red or Deezer: added
 *  now if they have answered, otherwise when they do. */
function showWithLrcRed(id, data) {
  const isrc = data.source === 'local' ? '' : songIsrc(id)
  data = withLrcRed(data, null, config)
  if (!isrc || !data.rows?.length) return render(data)
  if (translations.has(isrc)) return render(withLrcRed(data, translations.get(isrc), config))
  render(data)
  translations.ask(isrc, String(id)).then((found) => {
    saveLrcRed(id, isrc)
    if (lastLyrics === data && track.id === id && found) render(withLrcRed(data, found, config), true)
  })
}

const takeLyrics = () => {
  if (!enabled.lyrics || !view) return null
  const request = lyricsRequest
  lyricsRequest = null
  return request
}
const receiveLyrics = (id, data) => {
  if (!enabled.lyrics || id !== pendingId || id !== track.id) return
  if (data.early) {
    // While Spicy Lyrics takes its time. Its answer still comes.
    if (checking) return
    checking = { source: data.source, text: JSON.stringify(data.rows) }
    return showWithLrcRed(id, data)
  }
  pendingId = ''
  const saved = checking
  checking = null
  const isrc = songIsrc(id)
  const verdict = lyricsVerdict(saved, data, order)
  if (verdict === 'replace') lyricsCache.put(String(id), isrc, data, undefined, order)
  else if (verdict === 'keep' && saved) lyricsCache.update(String(id), { at: Date.now(), order: order.join() })
  if (isrc && (saved || translations.has(isrc))) translations.ask(isrc, String(id)).then(() => saveLrcRed(id, isrc))
  // The saved lyrics stay on screen unless there is something new.
  if (saved && (verdict !== 'replace' || (saved.source === data.source && JSON.stringify(data.rows) === saved.text))) {
    if (saved.source === data.source) addSpotify(data)
    return
  }
  showWithLrcRed(id, data)
}

// The SDK puts its box over the space for it, or in the corner of the page while
// Verse is closed.
const verify = $('#verify')
showChallengesIn(
  () => (verify.lastChild.offsetWidth ? verify.lastChild : null),
  (needed) => {
    verify.hidden = !needed
    // In a low window the sidebar ends above it, and the SDK's box would not.
    if (needed) verify.scrollIntoView({ block: 'nearest' })
    // Deezer's, shown while that took its time, wait for the click as well.
    if (!needed || !lastLyrics?.early || lastLyrics.sure || !pendingId) return
    checking = null
    render({ message: 'Checking Spicy Lyrics…' })
  },
)

mountModule('lyrics', () => {
  const timer = setInterval(async () => {
    const query = takeLyrics()
    if (!query) return
    const run = ++generation
    const current = () => enabled.lyrics && run === generation && track.id === query.id
    const data = await fetchLyrics(query, current, (own) => current() && receiveLyrics(query.id, own))
    if (current()) receiveLyrics(query.id, data)
  }, 350)
  return () => clearInterval(timer)
})

// ---------------------------------------------------------- highlight loop

// Lighting up words repaints them, which is most of what Verse costs, so how
// often is a setting (config.fps). Frames in between aren't even asked for, as
// each one also updates the moving background. Scrolling and fading keep the
// screen's rate.
const pacer = createPacer()
/** How often to look whether there is something to do, while paused. */
const REST = 100

let frameId
let waitId
function frame(now) {
  if (!view || !enabled.lyrics) return
  if (lyricsView.count && player()?.isPlaying?.()) {
    // Not less the time since `now`: all frames come that much after theirs.
    const wait = pacer.wait(now, config.fps)
    if (wait) waitId = setTimeout(askFrame, wait)
    else askFrame()
  } else {
    pacer.skip()
    waitId = setTimeout(askFrame, REST)
  }
  if (lyricsView.count) lyricsView.paint(playbackTime(now) + offsetSeconds())
}
const askFrame = () => (frameId = requestAnimationFrame(frame))
function restartFrames() {
  cancelAnimationFrame(frameId)
  clearTimeout(waitId)
  pacer.skip()
  if (view && enabled.lyrics) askFrame()
}

// ------------------------------------------------------------------ events

on('track', () => loadLyrics())
on('view', (previous) => {
  if (view && enabled.lyrics && !previous) resetClock()
  restartFrames()
  lyricsView.resume()
  if (enabled.lyrics && view && (!track.id || (!pendingId && !lyricsView.count && !lastLyrics?.lines))) loadLyrics()
})
on('config', (key) => {
  lyricsView.relight()
  if (useDeezer !== config.deezerTranslations) {
    useDeezer = config.deezerTranslations
    translations.clear()
    return loadLyrics()
  }
  if (usedSources !== sourceSettings()) {
    usedSources = sourceSettings()
    return loadLyrics()
  }
  if ((key === 'makers' || REDRAWS.includes(key)) && lastLyrics?.rows) render(lastLyrics, true)
})
on('module', (id) => {
  $('#card').hidden = $('#credits').hidden = $('#sync').hidden = !enabled.lyrics
  document.documentElement.toggleAttribute('data-verse-lyrics', enabled.lyrics)
  if (id !== 'lyrics') return
  restartFrames()
  if (enabled.lyrics) return loadLyrics()
  lastLyrics = null
  generation++
  dropClient()
  lyricsRequest = null
  pendingId = ''
  lyricsView.clear()
  lyricsBox.replaceChildren()
})
new ResizeObserver(lyricsView.resume).observe(lyricsBox)
