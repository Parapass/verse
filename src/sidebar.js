// Now Playing (module `sidebar`) and the expanded lyrics: opening them, and
// making room on Deezer's page. Also the player scrollbar (in Tweaks).
import { clamp, h } from '../shared/util.js'
import { emit, on, setViewName, view } from './core/app.js'
import { DEFAULTS, SIDEBAR_MAX, SIDEBAR_MIN, config, saveConfig } from './core/config.js'
import { enabled, mountModule } from './core/modules.js'
import { $, host, panel, root } from './core/shell.js'
import { MENU_STYLES } from './menu-styles.js'

// Verse's buttons in the player bar, like Deezer's beside them.
const BUTTON_STYLES = `
  [data-verse-button] {
    display: inline-grid; place-items: center; flex-shrink: 0; width: 32px; height: 32px; padding: 0;
    border: 0; border-radius: 256px; background: none; cursor: pointer;
    color: var(--tempo-colors-icon-neutral-primary-default, #fff);
  }
  [data-verse-button]:hover { background: var(--tempo-colors-background-neutral-tertiary-hovered, #2e2c30) }
  [data-verse-button]:active { background: var(--tempo-colors-background-neutral-tertiary-pressed, #38373b) }
  [data-verse-button][aria-pressed='true'] { color: var(--tempo-colors-icon-accent-primary-default, #bb73ff) }
  [data-verse-button]:disabled {
    background: none; color: var(--tempo-colors-icon-neutral-primary-disabled, #706e73); cursor: not-allowed;
  }
  [data-verse-quality] {
    flex-shrink: 0; margin-inline: 8px; white-space: nowrap; font-size: 12px; font-variant-numeric: tabular-nums;
    color: var(--tempo-colors-text-neutral-secondary-default, #a19fa4);
  }
  /* It would run into the time. */
  @media (width < 900px) { [data-verse-quality] { display: none } }
  [data-verse-button]:focus-visible { outline: 2px solid var(--tempo-colors-border-neutral-primary-focused, #ad47ff) }
`

// The player bar is fixed inside a zero-height wrapper. Keep its menus
// above the lyrics and resize only the browsing surface behind the sidebar.
// With the lyrics module on, also hide the "Play with lyrics" microphone
// buttons in tracklist rows: they open Deezer's old lyrics view.
// Matched by icon and row (not the translated label), so the player bar's
// own lyrics button is unaffected.
const pageStyles = new CSSStyleSheet()
pageStyles.replaceSync(`
  html[data-verse-expanded] { overflow: hidden !important; scrollbar-gutter: auto !important }
  html[data-verse-rail] { scrollbar-width: none !important }
  html[data-verse-rail]::-webkit-scrollbar { display: none !important }
  html[data-verse-side] #page_content { margin-right: var(--verse-space) !important; width: auto !important; min-width: 0 !important }
  html[data-verse-side] #page_content > * { max-width: 100% }
  html[data-verse-lyrics] [role='row'] button:has(svg[data-testid='MicrophoneIcon']):not(#page_player *) { display: none !important }
  ${BUTTON_STYLES}
  ${MENU_STYLES}
`)
document.adoptedStyleSheets = [...document.adoptedStyleSheets, pageStyles]

const grip = $('#grip')
const maxWidth = () => Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, innerWidth - 410), innerWidth)
let drag = null
let resizeFrame = 0

function setWidth(value) {
  config.width = clamp(Math.round(value), SIDEBAR_MIN, maxWidth())
  layout()
}
function flushDrag() {
  resizeFrame = 0
  if (drag) setWidth(drag.width + drag.start - drag.x)
}
function finishDrag(event) {
  if (event.pointerId !== drag?.id) return
  if (event.type === 'pointerup') drag.x = event.clientX
  cancelAnimationFrame(resizeFrame)
  flushDrag()
  drag = null
  grip.classList.remove('dragging')
  saveConfig()
}
grip.onpointerdown = (event) => {
  if (event.button !== 0 || drag) return
  event.preventDefault()
  grip.setPointerCapture(event.pointerId)
  const width = panel.getBoundingClientRect().width
  drag = { id: event.pointerId, start: event.clientX, x: event.clientX, width }
  grip.classList.add('dragging')
}
grip.onpointermove = (event) => {
  if (event.pointerId !== drag?.id) return
  drag.x = event.clientX
  if (!resizeFrame) resizeFrame = requestAnimationFrame(flushDrag)
}
grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = finishDrag
grip.ondblclick = () => {
  config.width = DEFAULTS.width
  layout()
  saveConfig()
}
grip.onkeydown = (event) => {
  const step = event.shiftKey ? 50 : 10
  const width = panel.getBoundingClientRect().width
  const targets = { ArrowLeft: width + step, ArrowRight: width - step, Home: SIDEBAR_MIN, End: maxWidth() }
  if (!Object.hasOwn(targets, event.key)) return
  event.preventDefault()
  event.stopPropagation()
  setWidth(targets[event.key])
  saveConfig()
}

// Deezer's document stays the scroll owner so lazy loading keeps working.
// This rail mirrors its native scrollbar at the browsing pane's right edge.
const rail = h('div', { id: 'pageRail', hidden: true, 'aria-label': 'Browse Deezer' }, h('div'))
root.append(rail)
let scrollRange = 0
let railFrame = 0

function syncRail() {
  railFrame = 0
  if (!enabled.rail || view === 'lyrics' || !observedBar?.isConnected) {
    rail.hidden = true
    return
  }
  const page = document.scrollingElement
  scrollRange = page.scrollHeight - page.clientHeight
  rail.hidden = scrollRange <= 0
  if (rail.hidden) return
  rail.firstChild.style.height = rail.clientHeight + scrollRange + 'px'
  if (Math.abs(rail.scrollTop - page.scrollTop) > 0.5) rail.scrollTop = page.scrollTop
}
function scheduleRail() {
  if (enabled.rail && view !== 'lyrics' && !railFrame) railFrame = requestAnimationFrame(syncRail)
}
mountModule('rail', () => {
  const observer = new ResizeObserver(scheduleRail)
  observer.observe(document.body)
  window.addEventListener('scroll', scheduleRail, { passive: true })
  return () => {
    observer.disconnect()
    window.removeEventListener('scroll', scheduleRail)
    cancelAnimationFrame(railFrame)
    railFrame = 0
    rail.hidden = true
  }
})
rail.onscroll = () => {
  if (view === 'lyrics' || rail.hidden || railFrame) return
  const page = document.scrollingElement
  if (Math.abs(rail.scrollTop - page.scrollTop) > 0.5) page.scrollTo({ top: rail.scrollTop, behavior: 'instant' })
}

let observedBar
const barObserver = new ResizeObserver(() => layout())

/** Whether Deezer's player bar was there at the last layout. */
export const hadBar = () => !!observedBar

/** Fit the panel above Deezer's player bar and make room for the sidebar. */
export function layout() {
  const html = document.documentElement
  const wrapper = document.querySelector('#page_player,.page-player')
  const inner = wrapper?.firstElementChild
  const bar = inner && getComputedStyle(inner).position === 'fixed' ? inner : wrapper
  if (bar !== observedBar) {
    barObserver.disconnect()
    observedBar = bar
    if (bar) barObserver.observe(bar)
  }
  const rect = bar?.getBoundingClientRect()
  const bottom = rect?.height && rect.top > 0 && rect.top < innerHeight ? Math.ceil(innerHeight - rect.top) : 80
  const width = Math.min(config.width, maxWidth())
  // The sidebar starts below Deezer's top bar, which keeps its full width
  // so the search box and account button stay where they always are.
  const topbar = document.getElementById('page_topbar')?.getBoundingClientRect()
  const top = topbar?.height && topbar.bottom > 0 && topbar.bottom < innerHeight / 3 ? Math.round(topbar.bottom) : 0
  host.style.setProperty('--top', top + 'px')
  grip.setAttribute('aria-valuemin', Math.min(SIDEBAR_MIN, maxWidth()))
  grip.setAttribute('aria-valuemax', maxWidth())
  grip.setAttribute('aria-valuenow', width)
  host.style.setProperty('--bottom', bottom + 'px')
  host.style.setProperty('--width', width + 'px')
  html.toggleAttribute('data-verse-expanded', view === 'lyrics')
  html.toggleAttribute('data-verse-rail', enabled.rail && !!bar)
  rail.style.right = view === 'side' ? width + 'px' : '0px'
  rail.hidden = !enabled.rail || !bar || view === 'lyrics' || scrollRange <= 0
  scheduleRail()
  if (view === 'side') {
    html.style.setProperty('--verse-space', width + 'px')
    html.setAttribute('data-verse-side', '')
  } else if (html.hasAttribute('data-verse-side')) {
    html.removeAttribute('data-verse-side')
    html.style.removeProperty('--verse-space')
  }
}
window.addEventListener('resize', layout)

/** Switch between 'side', 'lyrics' and '' (closed). The sidebar is there for as
 *  long as its module is on, so closing the lyrics goes back to it. */
export function setView(next) {
  if (!next && enabled.sidebar) next = 'side'
  if ((next === 'side' && !enabled.sidebar) || (next === 'lyrics' && !enabled.lyrics)) return
  if (next === view) return
  if (drag) finishDrag({ pointerId: drag.id })
  const previous = view
  setViewName(next)
  panel.hidden = !view
  panel.className = view
  layout()
  emit('view', previous)
}
/** Open the sidebar once the player is there. */
export function openSidebar(bar) {
  if (enabled.sidebar && !view && bar.querySelector('button')) setView('side')
}
$('#close').onclick = () => setView('')
$('#expand').onclick = () => setView(view === 'side' ? 'lyrics' : 'side')
$('#preview').onclick = () => setView('lyrics')

// The player bar's title and artist links open their page behind the
// expanded lyrics, so step aside for it. A new tab or window does not.
document.addEventListener(
  'click',
  (event) => {
    if (view !== 'lyrics' || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.target.closest?.('#page_player a[href]')) setView('')
  },
  true,
)

document.addEventListener(
  'keydown',
  (event) => {
    if (event.key !== 'Escape') return
    const open = root.querySelector('dialog[open]')
    if (open) {
      event.preventDefault()
      event.stopPropagation()
      open.close()
    } else if (
      view === 'lyrics' &&
      !document.activeElement?.closest('.chakra-popover__content,[role=dialog],[role=menu]')
    ) {
      // Deezer's own menus and popovers close first.
      event.stopPropagation()
      setView('')
    }
  },
  true,
)

on('config', layout)
on('module', () => {
  $('#expand').hidden = !enabled.sidebar || !enabled.lyrics
  if ((!enabled.lyrics && view === 'lyrics') || (!enabled.sidebar && view === 'side')) setView('')
})
