// Track details (module `details`): provider, label, ISRC, UPC and dates.
import { addButton, h } from '../shared/util.js'
import { COVER_URL, currentSong, on, track } from './core/app.js'
import { coverOf } from './covers.js'
import { gateway, songById } from './core/gateway.js'
import { icon } from './core/icons.js'
import { enabled, mountModule } from './core/modules.js'
import { closeOnBackdrop, root } from './core/shell.js'

const detailsDialog = h('dialog', { id: 'trackInfo', 'aria-label': 'Track details' })
detailsDialog.innerHTML =
  `<header><b>Track details</b><button aria-label="Close track details">${icon('close')}</button></header>` +
  '<div class="intro"><img alt=""><div><strong></strong><p></p></div></div>' +
  '<div class="provider"></div><div class="catalog"></div><small role="status"></small>'
root.append(detailsDialog)
const detailsStatus = detailsDialog.querySelector('small')
detailsDialog.querySelector('header button').onclick = () => detailsDialog.close()
closeOnBackdrop(detailsDialog)

// Album label/UPC come from Deezer's gateway (the details module, below).
let albumRequest = null
let detailsAlbum = ''
const albumCache = new Map()
const takeAlbum = () => {
  if (!enabled.details || !detailsDialog.open) return null
  const id = albumRequest
  albumRequest = null
  return id
}
const receiveAlbum = (id, data) => {
  if (data) {
    if (albumCache.size >= 60) albumCache.delete(albumCache.keys().next().value)
    albumCache.set(id, data)
  }
  if (detailsDialog.open && id === detailsAlbum) renderCatalog(data)
}

/** A value to click, which copies it, or `link` where given: { name, url }. */
function detailRow(parent, label, value, link) {
  const name = link?.name || label
  const row = h('div', {}, h('span', { textContent: label }))
  if (value) {
    const copy = addButton(row, String(value), async () => {
      try {
        await navigator.clipboard.writeText(link?.url || String(value))
        detailsStatus.textContent = name + ' copied'
      } catch {
        detailsStatus.textContent = 'Select the value to copy manually.'
      }
    })
    copy.title = 'Copy ' + name
  } else {
    row.append(h('span', { textContent: 'Unavailable' }))
  }
  parent.append(row)
}

/** Stream-subscription timestamp from Deezer's gateway (signed-in only). */
async function fetchStreamStamp(id) {
  if (!/^\d+$/.test(id)) return null
  try {
    const song = await gateway('song.getData', { sng_id: id })
    if (String(song?.SNG_ID) !== id) return null
    return {
      STREAM_SUB_TIMESTAMP: song.RIGHTS?.STREAM_SUB_TIMESTAMP ?? song.STREAM_SUB_TIMESTAMP,
      SNG_STREAM_SUB_TIMESTAMP: song.SNG_STREAM_SUB_TIMESTAMP,
      STREAM_SUB: song.STREAM_SUB,
    }
  } catch {
    return null
  }
}
let stampId = ''
let stampData = null
/** The song shown in Track details: the player's, or one from a track
 *  menu (fetched from the gateway, so it can be unreleased). */
let detailsSong = {}
let detailsFollowsPlayer = true

function formatStreamTime(song) {
  const raw =
    song.RIGHTS?.STREAM_SUB_TIMESTAMP ?? song.STREAM_SUB_TIMESTAMP ?? song.SNG_STREAM_SUB_TIMESTAMP ?? song.STREAM_SUB
  const value = String(raw ?? '').trim()
  let ms
  if (/^\d{9,10}$/.test(value)) ms = Number(value) * 1000
  else if (/^\d{12,13}$/.test(value)) ms = Number(value)
  else if (/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)$/i.test(value)) ms = Date.parse(value)
  if (!Number.isFinite(ms) || ms <= 0) return null
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
  }).format(ms)
}

/** "2021-11-12" → "Nov 12, 2021" in the system's way, or '' without a date. */
function formatDate(value) {
  const time = /^[12]\d{3}-\d\d-\d\d/.test(value || '') ? Date.parse(value.slice(0, 10)) : NaN
  return time ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(time) : ''
}

/** Under the title: the artists and when the song came out. */
function renderArtist(song, album) {
  const artists = song.ARTISTS?.map((a) => a.ART_NAME)
    .filter(Boolean)
    .join(', ')
  const dates = [song.DIGITAL_RELEASE_DATE, album?.release_date, song.PHYSICAL_RELEASE_DATE]
  const released = dates.map(formatDate).find(Boolean)
  const line = [artists || song.ART_NAME, released].filter(Boolean).join(' • ')
  detailsDialog.querySelector('p').textContent = line
}

/** The link to a track or album. The user's own uploads have no page. */
const pageOf = (kind, id) =>
  /^[1-9]\d*$/.test(id)
    ? { name: kind === 'track' ? 'Track link' : 'Album link', url: `https://www.deezer.com/${kind}/${id}` }
    : undefined

function renderCatalog(album) {
  const box = detailsDialog.querySelector('.catalog')
  box.replaceChildren()
  const song = detailsSong
  renderArtist(song, album)
  const id = String(song.SNG_ID || '')
  detailRow(box, 'Album', song.ALB_TITLE)
  detailRow(box, 'Record label', song.LABEL_NAME || album?.label)
  detailRow(box, 'ISRC', song.ISRC)
  detailRow(box, 'UPC', song.UPC || album?.upc)
  const stamp = (stampId === id && stampData && formatStreamTime(stampData)) || formatStreamTime(song)
  if (stamp) detailRow(box, 'Stream sub', stamp)
  detailRow(box, 'Track ID', id, pageOf('track', id))
  detailRow(box, 'Album ID', detailsAlbum, pageOf('album', detailsAlbum))
  detailsStatus.textContent =
    album === undefined && detailsAlbum
      ? 'Loading album credits…'
      : album === null && detailsAlbum
        ? 'Album lookup unavailable. Showing track metadata.'
        : 'Click any value to copy it.'
}

/** Provider row, with a local distributor alias when Deezer has no name. */
function renderProvider(song) {
  const box = detailsDialog.querySelector('.provider')
  box.replaceChildren()
  const id = String(song.PROVIDER_ID || '')
  detailRow(box, 'Provider ID', id)
  const name = song.PROVIDER_NAME || song.DISTRIBUTOR_NAME
  if (name) return detailRow(box, 'Distributor', name)
  if (!id) return

  const key = 'verse.provider.' + id
  // A name saved here wins over the shared list providers.cjs supplies.
  const alias = () => localStorage.getItem(key) || window.verseProviderDefaults?.[id] || ''
  const input = h('input', { placeholder: 'Distributor name', maxLength: 100, value: alias() })
  input.setAttribute('aria-label', 'Local distributor name')
  const form = h('form', {}, input, h('button', { textContent: 'Save' }))
  const row = box.firstElementChild
  const edit = addButton(row, '', () => {
    form.hidden = !form.hidden
    edit.setAttribute('aria-expanded', String(!form.hidden))
    if (!form.hidden) {
      input.value = alias()
      input.select()
    }
  })
  edit.className = 'aliasEdit'
  edit.title = edit.ariaLabel = 'Edit distributor name'
  edit.innerHTML = icon('pencil')
  const refresh = () => {
    const name = alias()
    row.querySelector('button').textContent = name ? name + ' · ' + id : id
    form.hidden = true
    edit.setAttribute('aria-expanded', 'false')
  }
  form.onsubmit = (event) => {
    event.preventDefault()
    const name = input.value.trim()
    if (name) localStorage.setItem(key, name)
    else localStorage.removeItem(key)
    // providers.cjs collects these and saves them to ~/.config/Verse.
    window.verseProviderChanges ??= Object.create(null)
    window.verseProviderChanges[id] = name
    refresh()
    edit.focus()
  }
  refresh()
  box.append(form)
}

const COVER_WIDTH = 64 // In verse.css, before --zoom.
/** Show a cover that the page (or the sidebar) has loaded already. When that is
 *  only a thumbnail, as in track lists, a sharp one takes its place once it is
 *  there. `art` is for songs without a picture ID. */
function showCover(id, art) {
  const picture = detailsDialog.querySelector('img')
  const loaded = [...document.images, ...root.querySelectorAll('section img')]
    .filter((image) => id && image.naturalWidth && image.currentSrc.includes(`/cover/${id}/`))
    .sort((a, b) => b.naturalWidth - a.naturalWidth)[0]
  const sharp = id ? COVER_URL(id) : art
  picture.hidden = !(loaded || sharp)
  if (picture.hidden) return
  picture.src = loaded?.currentSrc || sharp
  const shown = picture.src
  const zoom = Number(getComputedStyle(detailsDialog).zoom) || 1
  if (!loaded || loaded.naturalWidth >= COVER_WIDTH * zoom * devicePixelRatio) return
  const image = new Image()
  image.onload = () => {
    // Not when another song's details were opened meanwhile.
    if (picture.src === shown) picture.src = sharp
  }
  image.src = sharp
}

/** Show Track details for `song` (a Deezer song object), by default the
 *  one playing. Gateway songs already carry their stream timestamp. */
export function openDetails(song = currentSong(), followsPlayer = true) {
  if (!enabled.details) return
  detailsSong = song
  detailsFollowsPlayer = followsPlayer
  const id = String(song.SNG_ID || '')
  const own = coverOf(id)
  showCover(own ? '' : song.ALB_PICTURE, own || (followsPlayer ? track.art : ''))
  detailsDialog.querySelector('strong').textContent = song.SNG_TITLE || (id ? 'Track ' + id : 'Nothing playing')
  renderProvider(song)

  detailsAlbum = String(song.ALB_ID || '')
  albumRequest = detailsAlbum && !albumCache.has(detailsAlbum) ? detailsAlbum : null
  stampData = null
  stampId = id
  renderCatalog(albumCache.get(detailsAlbum))
  if (!detailsDialog.open) detailsDialog.showModal()

  if (!id || song.RIGHTS) return
  fetchStreamStamp(id).then((result) => {
    if (!result || !detailsDialog.open || stampId !== id) return
    stampData = result
    renderCatalog(albumCache.get(detailsAlbum))
  })
}

/** Track details for any track by id, e.g. from a tracklist menu. */
export async function openTrackDetails(id) {
  if (!enabled.details || !/^\d{1,20}$/.test(id)) return
  if (id === track.id) return openDetails()
  const song = await songById(id)
  openDetails(song, false)
  if (!song.SNG_TITLE) detailsStatus.textContent = 'Deezer did not return details for this track.'
}

/** Keep the dialog on the song playing, if it was opened for that. */
export function followTrack() {
  if (detailsDialog.open && detailsFollowsPlayer) openDetails()
}

mountModule('details', () => {
  const timer = setInterval(() => {
    const album = takeAlbum()
    if (!album || !/^\d+$/.test(album)) return
    // Without the album's tracks (nb: 0). Only this method tells the UPC.
    gateway('deezer.pageAlbum', { alb_id: album, lang: 'en', tab: 0, header: true, nb: 0 })
      .then(({ DATA: a }) =>
        receiveAlbum(album, { label: a.LABEL_NAME || a.LABEL, upc: a.UPC, release_date: a.DIGITAL_RELEASE_DATE }),
      )
      .catch(() => receiveAlbum(album, null))
  }, 350)
  return () => clearInterval(timer)
})

on('module', () => {
  if (enabled.details) return
  detailsDialog.close()
  albumRequest = null
  stampId = ''
})
