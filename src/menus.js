// Track menus (module `menu`): Deezer's own menus at the mouse, sorted like
// Spotify's, with Verse's items.
import { on, currentSong, track } from './core/app.js'
import { chooseCover, coverOf, setCover } from './covers.js'
import { isLocal } from './local-songs.js'
import { openTrackDetails } from './details.js'
import { closeFlyout, clickMenu, hoverMenu, keyInMenu } from './flyouts.js'
import { songById } from './core/gateway.js'
import { icon } from './core/icons.js'
import { enabled, mountModule } from './core/modules.js'
import { say } from './core/notice.js'
import { ALBUM_COVER, ALBUM_MENU_BUTTON, CHEVRON, PLAYER_MENU_BUTTON, SHARE_LIST, isBackButton } from './menu-styles.js'

// Right-clicking a track in any tracklist opens Deezer's own track menu
// (its three-dot button) at the mouse, including in virtualized rows.
// Shift+right-click keeps the browser menu.
const MENU_BUTTON =
  'button[aria-label="View menu"],button[aria-label="Open context menu"],' +
  'button[aria-haspopup="menu"],button[data-testid*="context_menu"],' +
  // In any language.
  'button:has(> svg[data-testid=MoreHorizontalIcon])'

/** The track's menu button for a right-click on `target`: a tracklist
 *  row's three-dot button, or for the player bar's title and artists the
 *  (hidden) plus button, which opens the same menu for the current song. */
function menuButtonFor(target) {
  if (target.closest('input,textarea,a[href^="http"],[contenteditable=true],[role=menu],[role=dialog]')) return null
  if (target.closest('#page_player')) {
    if (!target.closest('[data-testid=item_title],[data-testid=item_subtitle]')) return null
    return document.querySelector(PLAYER_MENU_BUTTON)
  }
  const row = target.closest('[role=row],tr')
  if (!row?.closest('[role=grid],table,[role=table]')) return null
  return row.querySelector(MENU_BUTTON)
}

function trackMenu(event) {
  if (event.shiftKey) return
  const target = event.target
  if (!(target instanceof Element)) return
  const menu = menuButtonFor(target)
  if (!menu || menu.disabled || menu.getAttribute('aria-disabled') === 'true') return
  event.preventDefault()
  event.stopPropagation()
  const at = { x: event.clientX, y: event.clientY }
  const open = async () => {
    if (menu.matches(PLAYER_MENU_BUTTON)) await Promise.race([loadCredits(), new Promise((r) => setTimeout(r, 400))])
    if (!enabled.menu || !menu.isConnected) return
    const player = menu.matches(PLAYER_MENU_BUTTON)
    const full = player && useTracklistMenu(menu)
    if (menu.getAttribute('aria-expanded') !== 'true') menu.click()
    pinMenu(menu, at)
    if (full) decorateMenu(menu, track.id ? trackItems(menu, track.id) : [], track.id)
    else if (player) showSongMenu(menu, at)
  }
  // On Linux contextmenu fires on mouse down. Opening before the button is
  // released would let the release close the menu as an outside click.
  if (rightButtonDown) {
    const released = () => {
      clearTimeout(fallback)
      setTimeout(open)
    }
    const fallback = setTimeout(() => {
      removeEventListener('pointerup', released, true)
      open()
    }, 1500)
    addEventListener('pointerup', released, { capture: true, once: true })
  } else {
    setTimeout(open, 40)
  }
}
// ----- Verse items in Deezer's menus

/** An icon for a menu item, sized and classed like Deezer's own. */
function menuIcon(model, name) {
  const template = document.createElement('template')
  template.innerHTML = icon(name)
  const svg = template.content.firstElementChild
  const { width, height } = model.getBoundingClientRect()
  svg.setAttribute('class', model.getAttribute('class') || '')
  if (width) svg.setAttribute('width', width)
  if (height) svg.setAttribute('height', height)
  // Deezer's icon class fills shapes; Verse's icons are outlines.
  for (const node of [svg, ...svg.children]) {
    node.style.setProperty('fill', 'none', 'important')
    node.style.setProperty('stroke', 'currentColor', 'important')
  }
  return svg
}

/** Adds the items last asked for to a list, by menu. */
const menuItems = new WeakMap()

/** The list of a song's actions. Local songs can't be shared. */
const mainList = (content, id) =>
  content.querySelector(SHARE_LIST) || (isLocal(id) ? content.querySelector('ul:has(> li > button > svg)') : null)

/** Add Verse's `items` ({ key, label, icon(model), run }) to a menu's main
 *  list, as copies of its Share item, and again whenever Deezer rebuilds
 *  the list (after Back from a submenu). CSS sorts them in. With the
 *  track's `id`, Share gets a flyout too. */
function decorateMenu(button, items, id = '', tries = 0) {
  const content = document.getElementById(button.getAttribute('aria-controls') || '')
  const list = content && mainList(content, id)
  if (!list) {
    if (tries < 20) requestAnimationFrame(() => decorateMenu(button, items, id, tries + 1))
    return
  }
  const add = (into) => {
    // A menu Deezer uses again may still have items from before.
    for (const old of into.querySelectorAll(':scope > li[data-verse-item]')) {
      if (!items.some(({ key }) => key === old.getAttribute('data-verse-item'))) old.remove()
    }
    for (const { key, label, icon: makeIcon, run } of items) {
      const there = into.querySelector(`:scope > li[data-verse-item='${key}']`)
      if (there?.getAttribute('data-verse-for') === String(id)) continue
      there?.remove()
      const item = (
        into.querySelector(':scope > li:has(svg[data-testid=ShareIcon])') ||
        into.querySelector(':scope > li:not([data-verse-item]):has(> button > svg)')
      ).cloneNode(true)
      item.setAttribute('data-verse-item', key)
      item.setAttribute('data-verse-for', id)
      const svg = item.querySelector('svg')
      svg.replaceWith(makeIcon(svg))
      item.querySelector(CHEVRON)?.remove()
      item.querySelector('span').textContent = label
      item.querySelector('button').addEventListener('click', (event) => {
        event.stopPropagation()
        run(item.querySelector('span'))
      })
      into.append(item)
    }
    const share = into.querySelector(':scope > li:has(svg[data-testid=ShareIcon]) > button')
    const chevron = into.querySelector(`:scope > li > button > ${CHEVRON}`)
    if (enabled.menu && id && share && chevron && !share.querySelector(CHEVRON)) share.append(chevron.cloneNode(true))
  }
  if (id) content.setAttribute('data-verse-track', id)
  add(list)
  // Deezer rebuilds the list when the menu reopens or returns from a
  // submenu. Adding the items at once keeps the menu from changing size.
  const watched = menuItems.has(content)
  menuItems.set(content, add)
  if (watched) return
  new MutationObserver(() => {
    const current = mainList(content, content.getAttribute('data-verse-track'))
    if (current) menuItems.get(content)(current)
  }).observe(content, { childList: true, subtree: true })
}

/** Items from mods: { key, label, icon, run(id) }. */
export const modItems = new Set()

/** Verse's items for track `id` in `button`'s menu, by enabled module. */
const trackItems = (button, id) =>
  isLocal(id)
    ? localItems(button, id)
    : [...(enabled.details ? [detailsItem(button, id)] : []), ...[...modItems].map((item) => modItem(button, id, item))]

/** For local songs: a cover of the user's own. */
function localItems(button, id) {
  if (!enabled.covers) return []
  const item = (key, label, name, run) => ({
    key,
    label,
    icon: (model) => menuIcon(model, name),
    run: () => {
      if (button.getAttribute('aria-expanded') === 'true') button.click()
      run()
    },
  })
  const choose = () => chooseCover(id, (problem) => say(problem, 6))
  if (!coverOf(id)) return [item('cover-add', 'Add cover…', 'image', choose)]
  return [
    item('cover-change', 'Change cover…', 'image', choose),
    item('cover-remove', 'Remove cover', 'close', () => setCover(id, null)),
  ]
}

const modItem = (button, id, { key, label, icon, run }) => ({
  key,
  label,
  icon: (model) => menuIcon(model, icon),
  run: () => {
    if (button.getAttribute('aria-expanded') === 'true') button.click()
    run(id)
  },
})

/** Close `button`'s menu, then open Track details for `id`. */
const detailsItem = (button, id) => ({
  key: 'details',
  label: 'Track details',
  icon: (model) => menuIcon(model, 'info'),
  run: () => {
    if (button.getAttribute('aria-expanded') === 'true') button.click()
    openTrackDetails(id)
  },
})

/** The track id of a tracklist row, from the data Deezer's React
 *  components hold for it: the row ({ id, type: 'song' }) or its tracking
 *  context ({ item: 'track', itemId }). Negative for local songs. Empty if
 *  not found. */
export function rowSongId(row) {
  let fiber = row[Object.keys(row).find((key) => key.startsWith('__reactFiber'))]
  for (let i = 0; fiber && i < 15; i++, fiber = fiber.return) {
    const value = fiber.memoizedProps?.value
    const id = String(
      value?.item === 'track' ? value.itemId : value?.type === 'song' || value?.type === 'track' ? value.id : '',
    )
    if (/^-?\d{1,20}$/.test(id)) return id
  }
  return ''
}

/** The track id of a menu button outside tracklists, such as on the Top
 *  Result of a search, from the song Deezer gave its menu. Empty for albums,
 *  artists and others. */
function cardSongId(button) {
  let fiber = button[Object.keys(button).find((key) => key.startsWith('__reactFiber'))]
  for (let i = 0; fiber && i < 25; i++, fiber = fiber.return) {
    const props = fiber.memoizedProps
    if (!props?.popperId || !props.data?.data) continue
    const id = String(props.data.data.SNG_ID ?? '')
    return /^-?\d{1,20}$/.test(id) ? id : ''
  }
  return ''
}

// Track details and Share's flyout in every track menu of a
// tracklist or card, however it is opened.
document.addEventListener(
  'click',
  (event) => {
    if (!(enabled.details || enabled.menu || enabled.covers || modItems.size) || !(event.target instanceof Element))
      return
    const button = event.target.closest(MENU_BUTTON)
    if (!button || button.getAttribute('aria-expanded') === 'true') return
    const row = button.closest('[role=row]')
    const id = row ? rowSongId(row) : cardSongId(button)
    if (id) requestAnimationFrame(() => decorateMenu(button, trackItems(button, id), id))
  },
  true,
)

/** Copy cover, in an album page's menu instead of Zoom on the Cover: the
 *  link to a PNG at 1000 pixels. Smaller
 *  originals come in their own size. */
const coverItem = (button) => ({
  key: 'cover',
  label: 'Copy cover',
  icon: (model) => menuIcon(model, 'copy'),
  run: async (text) => {
    const src = document.querySelector(`${ALBUM_COVER} img`)?.src || ''
    const picture = src.match(/\/images\/cover\/([0-9a-f]{32})\//)?.[1]
    try {
      if (!picture) throw new Error('no cover')
      await navigator.clipboard.writeText(
        `https://cdn-images.dzcdn.net/images/cover/${picture}/1000x1000-none-100-0-0.png`,
      )
      text.textContent = 'Copied!'
    } catch {
      text.textContent = 'Could not copy'
    }
    setTimeout(() => {
      text.textContent = 'Copy cover'
      if (button.getAttribute('aria-expanded') === 'true') button.click()
    }, 700)
  },
})

/** Clicking an album page's cover zooms it. Only Deezer's own menu item can
 *  open that view, so this opens the menu unseen and uses the item. */
async function zoomCover() {
  const button = document.querySelector(ALBUM_MENU_BUTTON)
  if (!button || document.documentElement.hasAttribute('data-verse-zooming')) return
  document.documentElement.setAttribute('data-verse-zooming', '')
  try {
    if (button.getAttribute('aria-expanded') !== 'true') button.click()
    for (let i = 0; i < 30; i++) {
      await new Promise(requestAnimationFrame)
      const content = document.getElementById(button.getAttribute('aria-controls') || '')
      const zoom = content?.querySelector('li svg[data-testid=EyeOutlinedIcon]')?.closest('button')
      if (!zoom || button.getAttribute('aria-expanded') !== 'true') continue
      zoom.click()
      break
    }
    // Shut while still fading in, the menu would stay as an unseen box.
    await new Promise((r) => setTimeout(r, 300))
    if (button.getAttribute('aria-expanded') === 'true') button.click()
    button.blur()
  } finally {
    // The menu fades out first.
    setTimeout(() => document.documentElement.removeAttribute('data-verse-zooming'), 300)
  }
}

function clickAlbum(event) {
  if (!(event.target instanceof Element)) return
  if (event.target.closest(ALBUM_COVER)) return void zoomCover()
  const button = event.target.closest(ALBUM_MENU_BUTTON)
  if (button && button.getAttribute('aria-expanded') !== 'true')
    requestAnimationFrame(() => decorateMenu(button, [coverItem(button)]))
}

/** Song contributors by track id, for See song credits: the player's song
 *  lacks them. Loaded when the mouse reaches the title or artists. */
const credits = new Map()
async function loadCredits() {
  const { id } = track
  if (!id || credits.has(id)) return
  const song = await songById(id)
  if (song.SNG_CONTRIBUTORS) credits.set(id, song.SNG_CONTRIBUTORS)
}
const preloadCredits = (event) => {
  if (event.target.closest?.('#page_player [data-testid=item_title],#page_player [data-testid=item_subtitle]'))
    loadCredits()
}

/** Make the player's plus button open the same menu tracklists have. Both
 *  are one React component, but the player starts it on the playlist picker
 *  (forceShowPlaylists) and wraps the song ({ SONG }), so Deezer thinks it
 *  is unplayable and leaves out Listen next, Add to queue and others. This
 *  corrects those props as the menu renders. False if Deezer's component is
 *  not as expected; showSongMenu then makes do with the player's own menu. */
function useTracklistMenu(button) {
  let fiber = button[Object.keys(button).find((key) => key.startsWith('__reactFiber'))]
  for (let i = 0; fiber && i < 25; i++, fiber = fiber.return) {
    const props = fiber.memoizedProps
    if (typeof fiber.type !== 'function' || !props?.popperId || !props.data?.data) continue
    if (fiber.type.verseMenu) return true
    if (!props.data.data.SONG || !('forceShowPlaylists' in props.data)) return false
    const original = fiber.type
    const patched = (props) => {
      const song = props.data?.data?.SONG
      if (!enabled.menu || !song) return original(props)
      const playing = currentSong()
      const data = String(playing.SNG_ID) === String(song.SNG_ID) ? { ...song, ...playing } : { ...song }
      data.SNG_CONTRIBUTORS ??= credits.get(String(song.SNG_ID))
      return original({ ...props, data: { ...props.data, data, forceShowPlaylists: false } })
    }
    patched.verseMenu = true
    // React renders a mounted component from its fiber's type, and matches
    // it to new elements by elementType, so this lasts until it unmounts.
    fiber.type = patched
    if (fiber.alternate) fiber.alternate.type = patched
    return true
  }
  return false
}

/** Fallback for useTracklistMenu.
 *  The player's plus button opens its menu on the playlist picker, with
 *  the song's other actions behind Back. For a right-click show those
 *  actions instead (`openMain`), plus Add to playlist… (which reopens the
 *  menu, as it starts on the picker) and Track details. */
function showSongMenu(button, at, openMain = true, tries = 0) {
  const content = document.getElementById(button.getAttribute('aria-controls') || '')
  const back = content && [...content.querySelectorAll('button')].find((b) => isBackButton(b) && b.offsetParent)
  if (!back || !mainList(content, track.id)) {
    if (tries < 20) requestAnimationFrame(() => showSongMenu(button, at, openMain, tries + 1))
    return
  }
  if (openMain) back.click()
  const playlist = {
    key: 'playlist',
    label: 'Add to playlist…',
    icon: () => button.querySelector('svg').cloneNode(true),
    run: () => {
      button.click()
      // Reopen once Deezer has removed the closed menu, so it starts fresh
      // on the picker instead of keeping the panel shown before.
      const started = Date.now()
      const reopen = () => {
        if (document.getElementById(button.getAttribute('aria-controls') || '') && Date.now() - started < 600) {
          requestAnimationFrame(reopen)
          return
        }
        if (button.getAttribute('aria-expanded') !== 'true') button.click()
        pinMenu(button, at)
        showSongMenu(button, at, false)
      }
      requestAnimationFrame(reopen)
    },
  }
  decorateMenu(button, [playlist, ...(track.id ? trackItems(button, track.id) : [])], track.id)
}

let rightButtonDown = false
const trackButton = (event) => {
  if (event.button === 2) rightButtonDown = event.type === 'pointerdown'
}

// Deezer positions the menu with Popper next to the three-dot button. Pin
// it to the mouse instead, like Spotify: open down and right, flipping up
// or left at the window edges. A stylesheet rule with !important beats
// Popper's inline transform; the pin is removed when the menu closes, so
// the three-dot button still opens it in the usual place.
let unpinMenu = null
let menuSize = [320, 480]
function pinMenu(button, at, tries = 0) {
  unpinMenu?.()
  const content = document.getElementById(button.getAttribute('aria-controls') || '')
  const popper = content?.closest('.chakra-popover__popper')
  if (!popper) {
    if (tries < 20) requestAnimationFrame(() => pinMenu(button, at, tries + 1))
    return
  }
  const place = () => {
    // Layout size, unaffected by the opening scale animation. Before the
    // menu has rendered, assume the last one's size: Deezer focuses the menu as
    // it opens, and if any of it were off-screen that would scroll the
    // page, which closes the menu.
    if (content.offsetHeight) menuSize = [content.offsetWidth, content.offsetHeight]
    const [width, height] = menuSize
    const x = at.x + width + 8 > innerWidth ? Math.max(8, at.x - width) : at.x
    const y = at.y + height + 8 > innerHeight ? Math.max(8, at.y - height) : at.y
    // The popper is absolutely positioned in its offset parent (usually the
    // scrolled document), so convert from window coordinates.
    const origin = (popper.offsetParent || document.documentElement).getBoundingClientRect()
    popper.style.setProperty('--verse-menu-x', Math.round(x - origin.left) + 'px')
    popper.style.setProperty('--verse-menu-y', Math.round(y - origin.top) + 'px')
  }
  place()
  popper.setAttribute('data-verse-pinned', '')
  // The menu changes size when it shows a submenu (Add to playlist…).
  const resize = new ResizeObserver(place)
  resize.observe(content)
  // A closing menu fades out, so it keeps its place until it is hidden
  // (Deezer hides the popper at once, but its content only after the fade).
  let closing = false
  const unpin = () => unpinMenu?.()
  const hidden = () => {
    if (!closing) return
    if (content.isConnected && getComputedStyle(content).visibility !== 'hidden') requestAnimationFrame(hidden)
    else unpin()
  }
  const closed = new MutationObserver(() => {
    if (button.getAttribute('aria-expanded') === 'true' && button.isConnected) {
      // Opened again during the fade, by the three-dot button itself.
      if (closing) unpin()
    } else if (!closing) {
      closing = true
      hidden()
    }
  })
  closed.observe(button, { attributes: true, attributeFilter: ['aria-expanded'] })
  unpinMenu = () => {
    closing = false
    resize.disconnect()
    closed.disconnect()
    popper.removeAttribute('data-verse-pinned')
    unpinMenu = null
  }
}

mountModule('menu', () => {
  document.addEventListener('contextmenu', trackMenu, true)
  document.addEventListener('pointermove', hoverMenu, true)
  document.addEventListener('click', clickMenu, true)
  document.addEventListener('click', clickAlbum, true)
  document.addEventListener('keydown', keyInMenu, true)
  document.addEventListener('pointerover', preloadCredits, true)
  addEventListener('pointerdown', trackButton, true)
  addEventListener('pointerup', trackButton, true)
  return () => {
    document.removeEventListener('contextmenu', trackMenu, true)
    document.removeEventListener('pointermove', hoverMenu, true)
    document.removeEventListener('click', clickMenu, true)
    document.removeEventListener('click', clickAlbum, true)
    document.removeEventListener('keydown', keyInMenu, true)
    closeFlyout()
    document.removeEventListener('pointerover', preloadCredits, true)
    removeEventListener('pointerdown', trackButton, true)
    removeEventListener('pointerup', trackButton, true)
    unpinMenu?.()
  }
})

on('module', () => document.documentElement.toggleAttribute('data-verse-menu', enabled.menu))
