// Follows Deezer's player, and puts Verse's buttons in its bars.
import { h } from '../shared/util.js'
import { COVER_URL, on, player, setArt, setTrack, track, view } from './core/app.js'
import { coverOf } from './covers.js'
import { icon } from './core/icons.js'
import { enabled } from './core/modules.js'
import { $ } from './core/shell.js'
import { followTrack, openDetails } from './details.js'
import { updatePlayingFrom } from './playing-from.js'
import { qualityLabel, updateQuality } from './quality.js'
import { openSettings } from './settings.js'
import { hadBar, layout, openSidebar, setView } from './sidebar.js'
import { placeUpdateButton } from './update.js'

export const playerButtons = {}
for (const [name, title] of Object.entries({
  info: 'Track details',
  lyrics: 'Lyrics',
})) {
  const button = h('button', {
    type: 'button',
    title,
    ariaLabel: title,
    innerHTML: icon(name),
  })
  button.onclick = (event) => {
    event.stopPropagation()
    if (name === 'info') {
      syncPlayer()
      openDetails()
    } else {
      // The queue would cover the lyrics.
      const closeQueue = openQueue()
      closeQueue?.click()
      setView(view === name && !closeQueue ? '' : name)
    }
  }
  button.dataset.verseButton = name
  playerButtons[name] = button
}

/** The button that closes Deezer's queue, while that is open. Deezer puts it in
 *  the player's element, after the row with the controls. */
const openQueue = () =>
  document.querySelector('#page_player > :first-child ~ * svg[data-testid=ChevronBottomIcon]')?.closest('button')

/** Deezer's artwork where ours has taken its place. */
const replaced = new WeakMap()
/** Give the system, too, the cover the user has for a local song. */
function showToSystem(meta, own) {
  if (!meta || (own ? meta.artwork[0]?.src === own : !replaced.has(meta))) return
  if (!replaced.has(meta)) replaced.set(meta, meta.artwork)
  meta.artwork = own ? [{ src: own, sizes: '800x800', type: 'image/jpeg' }] : replaced.get(meta)
  if (!own) replaced.delete(meta)
}

/** Place Verse's buttons in Deezer's player bar (hiding its own lyrics
 *  button) and pick up track changes. Runs every 600 ms. */
export function syncPlayer() {
  const bar = document.querySelector('#page_player,.page-player')
  if (!bar) {
    if (hadBar()) layout()
    return
  }
  layout()
  placePlayerButtons(bar)
  placeTopbarButton()

  const song = player()?.getCurrentSong?.()
  const meta = navigator.mediaSession?.metadata
  const id = String(song?.SNG_ID || '')
  const changed = id !== track.id
  if (changed) {
    setTrack({
      id,
      artists: song?.ARTISTS?.map((a) => a.ART_NAME)
        .filter(Boolean)
        .join(', '),
      isrc: song?.ISRC,
      title: song?.SNG_TITLE || meta?.title,
      artist: song?.ART_NAME || meta?.artist,
      album: song?.ALB_TITLE || meta?.album,
      duration: Number(song?.DURATION || player()?.duration || 0),
    })
    $('article h2').textContent = track.title || 'Nothing playing'
    $('article p').textContent = track.artist || ''
  }
  openSidebar(bar)

  const own = coverOf(id)
  showToSystem(meta, own)
  const art = own || (song?.ALB_PICTURE ? COVER_URL(song.ALB_PICTURE) : meta?.artwork?.at(-1)?.src)
  const cover = $('article img')
  if (art && art !== track.art && (own || art.startsWith('https://'))) {
    cover.src = art
    $('#wash').style.backgroundImage = 'url(' + JSON.stringify(art) + ')'
    setArt(art)
  } else if (!art) {
    cover.removeAttribute('src')
    $('#wash').style.backgroundImage = 'none'
  }
  if (view) updatePlayingFrom()
  if (changed) followTrack()
}

// Deezer's own lyrics button, hidden while the lyrics module replaces it.
let hiddenLyrics = null
function restoreLyricsButton() {
  if (!hiddenLyrics) return
  const { button, display, priority } = hiddenLyrics
  button.style.setProperty('display', display, priority)
  hiddenLyrics = null
}

/** Put Verse's buttons beside Deezer's: Track details after
 *  the add-to-playlist button, and Lyrics in place of Deezer's lyrics button (or before the queue button). Buttons of disabled
 *  modules are removed. */
function placePlayerButtons(bar) {
  const ours = [...Object.values(playerButtons), qualityLabel]
  // Not the open queue after it (openQueue), whose songs and buttons would match.
  const row = bar.firstElementChild
  const controls = [...(row || bar).querySelectorAll('button,[role="button"],a')].filter((b) => !ours.includes(b))
  const describe = (b) =>
    [b.dataset.testid, b.title, b.ariaLabel, b.getAttribute('href'), b.querySelector('svg')?.dataset.testid].join(' ')
  const find = (pattern) => controls.find((b) => pattern.test(describe(b)))
  const nativeLyrics = find(/lyrics|paroles|letra[s]?\b|songtext|testo\b/i)
  const favoriteIndex = controls.findIndex((b) => b.dataset.testid?.startsWith('add_to_favorite_button'))
  const addToPlaylist =
    controls.find((b) => b.ariaLabel === 'Open context menu') ||
    find(/playlist.*add|add.*playlist/i) ||
    (favoriteIndex >= 0 ? controls[favoriteIndex + 1] : null)
  const left = row?.firstElementChild || bar
  const right = row?.lastElementChild || bar
  const { info, lyrics } = playerButtons

  if (hiddenLyrics && (!enabled.lyrics || hiddenLyrics.button !== nativeLyrics)) restoreLyricsButton()
  if (nativeLyrics && enabled.lyrics && !hiddenLyrics) {
    hiddenLyrics = {
      button: nativeLyrics,
      display: nativeLyrics.style.getPropertyValue('display'),
      priority: nativeLyrics.style.getPropertyPriority('display'),
    }
    nativeLyrics.style.setProperty('display', 'none', 'important')
  }

  /** Insert the visible parts of `group` in order after `anchor`, or at
   *  the start of `container` without one. */
  function place(container, anchor, group) {
    for (const [button, visible] of group) {
      if (!visible) {
        button.remove()
        continue
      }
      if (anchor) {
        if (anchor.nextElementSibling !== button) anchor.after(button)
      } else if (button.parentNode !== container || container.firstElementChild !== button) {
        container.prepend(button)
      }
      anchor = button
    }
  }
  // With Track menus on, it is in the song's menu (right-click the title).
  place(left, addToPlaylist, [[info, enabled.details && !enabled.menu]])
  // Without Deezer's lyrics button (tracks without lyrics), go before the
  // queue button, skipping our own buttons when looking for the anchor.
  let rightBox = nativeLyrics?.parentElement
  let rightAnchor = nativeLyrics
  const queue = !nativeLyrics && find(/queue/i)
  if (queue) {
    rightBox = queue.parentElement
    rightAnchor = queue.previousElementSibling
    while (rightAnchor && ours.includes(rightAnchor)) rightAnchor = rightAnchor.previousElementSibling
  }
  place(rightBox || right, rightAnchor, [
    [qualityLabel, updateQuality()],
    [lyrics, enabled.lyrics],
  ])
}

// Verse settings sit in Deezer's top bar, between the notifications bell
// and the profile avatar. The button borrows the bell's classes so it
// looks like Deezer's own top bar buttons.
const topbarButton = h('button', {
  type: 'button',
  title: 'Verse settings',
  ariaLabel: 'Verse settings',
  innerHTML: icon('settings'),
  onclick: () => openSettings(),
})
// The avatar fills its button and the icons do not, hence the room before it.
topbarButton.style.cssText =
  'display:inline-grid;place-items:center;width:32px;height:32px;margin:0 8px 0 16px;padding:0'

function placeTopbarButton() {
  const topbar = document.querySelector('.page-topbar')
  if (!topbar) return
  const bell = topbar.querySelector('button[aria-label="Notifications"]')
  const profile = topbar.querySelector('[data-testid="topbar-profile"]')
  if (bell && !topbarButton.dataset.styled) {
    topbarButton.className = bell.className.replace(/\bpopper-wrapper\b/, '')
    topbarButton.dataset.styled = '1'
  }
  if (profile) {
    if (profile.previousElementSibling !== topbarButton) profile.before(topbarButton)
  } else if (bell) {
    if (bell.nextElementSibling !== topbarButton) bell.after(topbarButton)
  } else if (!topbar.contains(topbarButton)) {
    topbar.append(topbarButton)
  }
  placeUpdateButton(topbarButton)
}

on('view', () => {
  playerButtons.lyrics.setAttribute('aria-pressed', String(view === 'lyrics'))
})
on('module', () => enabled.lyrics || restoreLyricsButton())
on('switched', syncPlayer)
