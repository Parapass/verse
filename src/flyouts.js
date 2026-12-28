// Submenus beside a track menu, on hover (part of module `menu`).
import { CHEVRON, isBackButton } from './menu-styles.js'

// Deezer renders a menu's submenus (Add to playlist, See song credits) as
// panels next to its main list, clipped off to the side, and slides one
// over the list when its item is clicked. Verse clicks the item on hover
// and shows that same panel beside the menu, so its search, playlists and
// actions stay Deezer's own. Its Back button, now hidden, closes it.
const MENU = '.chakra-popover__content[data-testid=context-menu-content]'
let flyout = null // The open one: { row, panel, back, resize }
let flyoutWanted = null // The item under the pointer, until flyoutTimer
let flyoutTimer = 0
let flyoutTurn = 0 // Tells whether a newer request overtook a slow one
let passing = false // Verse itself is clicking a Deezer button
let trail = [] // Recent pointer positions

function pressQuietly(button) {
  passing = true
  try {
    button?.click()
  } finally {
    passing = false
  }
}

/** The menu item with a submenu at `target`, or null. */
const submenuRow = (target) => {
  const row = menuRow(target)
  return row?.querySelector(`:scope > button > ${CHEVRON}`) ? row : null
}
/** The main list's item at `target`, or null. */
const menuRow = (target) => {
  const row = target.closest('li')
  const frame = row?.closest(MENU)?.firstElementChild
  return frame?.firstElementChild?.contains(row) ? row : null
}

export function closeFlyout() {
  flyoutTurn++
  clearTimeout(flyoutTimer)
  flyoutWanted = null
  if (!flyout) return
  const { row, panel, back, resize } = flyout
  flyout = null
  resize.disconnect()
  row.removeAttribute('data-verse-open')
  panel.removeAttribute('data-verse-open')
  if (back?.isConnected) pressQuietly(back)
}

/** Show the submenu of `row`; with `focus`, move the keyboard into it. */
async function openFlyout(row, focus = false) {
  if (flyout?.row !== row) {
    const wasOpen = !!flyout
    closeFlyout()
    const turn = flyoutTurn
    // Let Deezer finish closing the last panel, or that change would be
    // taken for the new one opening.
    if (wasOpen) await new Promise(requestAnimationFrame)
    if (turn !== flyoutTurn || !row.isConnected) return
    const content = row.closest(MENU)
    const frame = content.firstElementChild
    let panel, back
    frame.setAttribute('data-verse-flyouts', '')
    if (row.querySelector('svg[data-testid=ShareIcon]')) panel = sharePanel(content, frame, row)
    else {
      // Deezer marks the panel it opens with another class.
      const panels = [...frame.children].slice(1).filter((p) => isBackButton(p.firstElementChild))
      const classes = panels.map((p) => p.className)
      pressQuietly(row.querySelector('button'))
      for (let i = 0; i < 10 && !panel; i++) {
        await (i ? new Promise(requestAnimationFrame) : null)
        panel = panels.find((p, n) => p.className !== classes[n])
      }
      back = panel?.firstElementChild
      if (turn !== flyoutTurn || !row.isConnected) {
        if (back?.isConnected) pressQuietly(back)
        return
      }
      if (!panel) {
        // Not as expected: leave the submenu to Deezer.
        frame.removeAttribute('data-verse-flyouts')
        return
      }
    }
    const resize = new ResizeObserver(placeFlyout)
    flyout = { row, panel, back, resize }
    row.setAttribute('data-verse-open', '')
    panel.setAttribute('data-verse-open', '')
    placeFlyout()
    resize.observe(panel)
    const playlists = playlistsIn(panel)
    if (playlists) resize.observe(playlists)
    // Again after the menu's opening animation, which scales it.
    setTimeout(placeFlyout, 250)
  }
  if (focus) flyout.panel.querySelector('input,li button')?.focus()
}

/** The full-height element inside the picker's scrolling list, or null. */
const playlistsIn = (panel) => panel.querySelector('input') && panel.querySelector('ul > div > div')

/** Right of the menu level with its item, or left if there is no room. */
function placeFlyout() {
  if (!flyout?.row.isConnected) return
  const { row, panel } = flyout
  // Deezer's playlist list fills the room it gets: give it what it needs.
  const list = playlistsIn(panel)
  if (list?.offsetHeight && !panel.querySelector('input').value) {
    const above = list.parentElement.getBoundingClientRect().top - panel.getBoundingClientRect().top
    panel.style.setProperty('--verse-fly-h', Math.ceil(above + list.offsetHeight + 12) + 'px')
  }
  const menu = panel.parentElement.getBoundingClientRect()
  const width = panel.offsetWidth
  const fits = menu.right + width + 4 <= innerWidth
  const x = fits ? menu.right - 4 : Math.max(8, menu.left - width + 4)
  const y = Math.max(8, Math.min(row.getBoundingClientRect().top - 8, innerHeight - panel.offsetHeight - 8))
  panel.style.setProperty('--verse-fly-x', Math.round(x - menu.left) + 'px')
  panel.style.setProperty('--verse-fly-y', Math.round(y - menu.top) + 'px')
}

/** Share's flyout, for the track the menu belongs to. Clicking Share itself
 *  still opens Deezer's dialog. */
function sharePanel(content, frame, row) {
  const id = content.getAttribute('data-verse-track')
  frame.querySelector(':scope > [data-verse-share]')?.remove()
  const closeMenu = () => {
    const button = document.querySelector(`[aria-controls="${CSS.escape(content.id)}"][aria-expanded=true]`)
    button?.click()
  }
  const list = document.createElement('ul')
  const add = (label, run) => {
    const item = row.cloneNode(true)
    item.removeAttribute('data-verse-open')
    item.querySelectorAll('svg').forEach((svg) => svg.remove())
    const text = item.querySelector('span')
    text.textContent = label
    item.querySelector('button').addEventListener('click', (event) => {
      event.stopPropagation()
      run(text)
    })
    list.append(item)
  }
  add('Copy link to song', async (text) => {
    try {
      await navigator.clipboard.writeText('https://www.deezer.com/track/' + id)
      text.textContent = 'Copied!'
      setTimeout(closeMenu, 700)
    } catch {
      text.textContent = 'Could not copy'
    }
  })
  add('Embed track', () => {
    window.open(`https://widget.deezer.com?type=tracks&id=${id}`, '_blank', 'noopener')
    closeMenu()
  })
  const panel = document.createElement('div')
  panel.setAttribute('data-verse-share', '')
  panel.append(list)
  frame.append(panel)
  return panel
}

/** Whether the pointer is on its way to the open flyout, crossing other
 *  items: inside the triangle from where it was to the flyout's near side. */
function headingToFlyout({ x, y }) {
  const from = trail[0]
  if (!flyout || !from) return false
  const panel = flyout.panel.getBoundingClientRect()
  const edge = panel.left > flyout.row.getBoundingClientRect().left ? panel.left : panel.right
  const progress = (x - from.x) / (edge - from.x)
  if (!(progress > 0 && progress <= 1)) return false
  const at = (corner) => from.y + (corner - from.y) * progress
  return y >= at(panel.top - 12) && y <= at(panel.bottom + 12)
}

export function hoverMenu(event) {
  if (flyout && !flyout.row.isConnected) closeFlyout()
  const target = event.target
  if (event.pointerType === 'touch' || !(target instanceof Element) || !target.closest(MENU)) return
  const now = performance.now()
  trail = trail.filter((point) => now - point.at < 120)
  const heading = headingToFlyout(event)
  trail.push({ x: event.clientX, y: event.clientY, at: now })
  const row = menuRow(target)
  if (!row || row === flyout?.row) {
    // In the flyout, on a divider, or back on the item itself.
    clearTimeout(flyoutTimer)
    flyoutWanted = null
    return
  }
  // Not restarted by further movement on the same item, or drifting across
  // it would keep the old submenu open.
  if (row === flyoutWanted) return
  flyoutWanted = row
  clearTimeout(flyoutTimer)
  flyoutTimer = setTimeout(
    () => {
      flyoutWanted = null
      if (!row.isConnected || !row.matches(':hover')) return
      if (submenuRow(row)) openFlyout(row)
      else closeFlyout()
    },
    heading ? 500 : 70,
  )
}

export function clickMenu(event) {
  if (passing || !(event.target instanceof Element)) return
  const row = submenuRow(event.target)
  if (!row || row.querySelector('svg[data-testid=ShareIcon]')) return
  event.preventDefault()
  event.stopPropagation()
  openFlyout(row, event.detail === 0) // 0: Enter or Space
}

/** Right opens the focused item's submenu, Left closes it. */
export function keyInMenu(event) {
  const { target, key } = event
  if (!(target instanceof Element) || event.ctrlKey || event.altKey || event.metaKey) return
  if (key === 'ArrowRight') {
    const row = submenuRow(target)
    if (!row) return
    event.preventDefault()
    openFlyout(row, true)
  } else if (key === 'ArrowLeft' && flyout?.panel.contains(target) && !target.value) {
    event.preventDefault()
    const { row } = flyout
    closeFlyout()
    row.querySelector('button').focus()
  }
}
