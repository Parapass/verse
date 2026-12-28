// Compact tracklists (tweak `compact`): lower rows without covers.
import { mountModule } from './core/modules.js'

/** Deezer's row height, and ours. */
const FULL = 56
const COMPACT = 36
/** Where titles start. */
const SLOT = 36
/** Room for the number, up to three digits, or the play button in its place. */
const ICON = 28
const NUMBER = 'data-verse-row-number'
/** Rows that show the play button instead of the number. */
const ACTIVE = ':hover, [aria-selected=true], :has(button:focus-visible)'
const HIDDEN = 'verse-row-number'
/** Deezer adds the cover a moment after the row, but its play button at once. */
const PLAY = '[role=gridcell] > :first-child > div > button'
const SONG = `[role=row]:has([data-testid=cover], ${PLAY})`
const COVER = '[role=gridcell]:has([data-testid=title]) > :first-child:has(> [data-testid=cover], > div > button)'
const LIST = `[role=grid]:has([role=row] :is([data-testid=cover], ${PLAY}))`
/** Marks those lists, and ones still loading. In the styles this is cheaper than
 *  :has(), which is checked again for every row that scrolls in. */
const MARK = 'data-verse-compact'
/** The grey rows before a list has loaded. */
const PLACEHOLDER = '[role=grid] [role=row][aria-hidden=true]'

const sheet = new CSSStyleSheet()
sheet.replaceSync(`
  /* The page scrolls, not the list. If a low row overflows, the list could scroll
     a little by itself, and would then draw its first rows instead of those in view. */
  [role=grid] [role=rowgroup] > div:has(> div > [role=row]) {
    overflow: clip !important;
  }
  [role=grid] ${SONG} {
    &::after {
      content: '';
      position: absolute;
      inset: auto 8px 0;
      height: 1px;
      background: rgb(128 128 128 / 0.18);
      pointer-events: none;
    }

    /* Long lists place their rows themselves, see below. */
    &[style*='height: ${FULL}px']:not([style*='absolute']) {
      height: ${COMPACT}px !important;
    }
    & [data-testid=cover] {
      display: none;
    }
    & [data-testid=title] {
      font-size: 14px;
    }

    /* The number gets a place of its own at the start of the row. */
    & [${NUMBER}] {
      position: relative;
      &::before {
        content: attr(${NUMBER});
        position: absolute;
        inset: 0 auto 0 0;
        display: flex;
        align-items: center;
        justify-content: center;
        width: ${ICON}px;
        color: var(--tempo-colors-text-neutral-secondary-default, #a19fa4);
        font-size: 14px;
        font-variant-numeric: tabular-nums;
        pointer-events: none;
      }
    }
    &:is(${ACTIVE}) [${NUMBER}]::before {
      content: none;
    }
    /* Titles start at the same place in every row, whatever the number in them. */
    & [data-testid=title] {
      margin-inline-start: calc(${SLOT}px - var(--verse-number-width, 0px));
    }
    & [role=gridcell]:has([data-testid=title]) > * {
      order: 1;
      margin-inline-start: 0;
    }
    & [role=gridcell]:has([data-testid=title]) > :last-child {
      margin-inline-start: 8px;
    }

    /* The play button was on the cover. It takes the place of the number, for the
       row at the mouse and the current song. */
    & ${COVER} {
      z-index: 1;
      width: ${SLOT}px;
      height: 32px;
      margin-inline-end: -${SLOT}px;
      opacity: 0;
      & > :not([data-testid=cover]) {
        display: flex;
        align-items: center;
        justify-content: center;
        width: ${ICON}px;
        height: 32px;
        opacity: 1;
        visibility: visible;
      }
      & button,
      & button:is(:hover, :active) {
        justify-content: center;
        width: ${ICON}px;
        min-width: 0;
        height: 32px;
        padding: 0;
        background: none;
        color: var(--tempo-colors-text-neutral-primary-default, #fff);
      }
      /* Deezer's ring is for the round button, and would be cut off here. */
      & button:focus-visible {
        width: 24px;
        height: 24px;
        min-height: 0;
        border-radius: 6px;
        outline: none;
        background: rgb(128 128 128 / 0.35);
        box-shadow: none;
      }
      & svg {
        width: 18px;
        height: 18px;
      }
      /* A playing song has a moving wave, made for the colored circle that is not
         here. Under the mouse it would shrink to dots, so that is a pause sign. */
      & svg:has(ellipse) {
        width: 16px;
        height: 16px;
        padding: 0;
      }
      & ellipse {
        fill: currentColor;
      }
      & button:has(ellipse):hover {
        & svg {
          display: none;
        }
        &::before {
          content: '';
          box-sizing: border-box;
          width: 11px;
          height: 13px;
          border: solid currentColor;
          border-width: 0 4px;
        }
      }
    }
    /* Chart playlists have an arrow before the number. */
    & ${COVER} ~ :has(> svg:only-child) {
      order: 0;
    }
    &:is(${ACTIVE}) ${COVER} {
      opacity: 1;
    }
  }
  ${PLACEHOLDER}[style*='height: ${FULL}px'] {
    height: ${COMPACT}px !important;
    & > :first-child > :first-child {
      width: ${SLOT}px;
      height: 0;
      margin: 0;
      opacity: 0;
    }
  }
  [role=grid][${MARK}] [role=columnheader]:first-child {
    padding-inline-start: ${SLOT}px;
  }
  /* The boxes on artist pages have a fixed height, for full rows. */
  #page_naboo_artist .top-content:has([role=gridcell] [data-testid=title]) {
    height: auto !important;
    /* Kept at the bottom of the box, this would now cover the last song. */
    & [role=grid] + a {
      position: static;
      margin-top: 16px;
    }
    & div:has(> [role=group] > img) + p {
      margin-top: 8px;
    }
  }
  ::highlight(${HIDDEN}) {
    color: transparent;
  }`)

// Long lists only draw the rows in view. React's list component places them by
// its `itemSize`, so that has to change too, or there would be gaps.
let on = false
const lists = new Set()

/** The list component that draws a row, if there is one. */
function listOf(row) {
  let fiber = row[Object.keys(row).find((key) => key.startsWith('__reactFiber'))]
  for (let i = 0; fiber && i < 20; i++, fiber = fiber.return) {
    const list = fiber.stateNode
    if (fiber.memoizedProps?.itemSize && list?._getRangeToRender && list.forceUpdate) return list
  }
  return null
}

/** Makes a list see our row height in the props React gives it. */
function adapt(list) {
  let given = list.props
  let ours
  Object.defineProperty(list, 'props', {
    configurable: true,
    enumerable: true,
    get: () => (on && given.itemSize === FULL ? (ours ??= { ...given, itemSize: COMPACT }) : given),
    set: (props) => {
      given = props
      ours = null
    },
  })
  lists.add(list)
}

// React draws at once, instead of a frame or two later, what changes in a click.
const click = new EventTarget()
function redraw(list) {
  click.addEventListener('click', () => list.forceUpdate(), { once: true })
  click.dispatchEvent(new Event('click'))
}

// The number is part of the title's text ("12. Song"), which is React's. So it is
// measured to line up the rows, painted transparent, and drawn again by our CSS.
const widths = new Map()
function numberOf(row) {
  const text = row.querySelector('[data-testid=title]')?.firstChild
  const number = text?.nodeType === Node.TEXT_NODE && /^\d+\.\s/.exec(text.data)?.[0]
  if (!number) return null
  const range = new Range()
  range.setStart(text, 0)
  range.setEnd(text, number.length)
  return { number, range }
}
function align(row) {
  const title = row.querySelector('[data-testid=title]')
  const found = title && numberOf(row)
  if (!title) return
  let width = 0
  if (found) {
    width = widths.get(found.number) || found.range.getBoundingClientRect().width
    if (width) widths.set(found.number, width)
  }
  // The part of the cell with the title: in chart playlists it is after an arrow.
  const cell = title.closest('[role=gridcell] > *')
  const number = found ? String(parseInt(found.number)) : ''
  if (cell && (cell.getAttribute(NUMBER) || '') !== number) {
    if (number) cell.setAttribute(NUMBER, number)
    else cell.removeAttribute(NUMBER)
  }
  const value = width + 'px'
  if (title.style.getPropertyValue('--verse-number-width') !== value)
    title.style.setProperty('--verse-number-width', value)
}
function hideNumbers() {
  const rows = [...document.querySelectorAll(`${LIST} [role=row]`)]
  const ranges = rows.map((row) => numberOf(row)?.range).filter(Boolean)
  CSS.highlights.set(HIDDEN, new Highlight(...ranges))
}

function update() {
  for (const grid of document.querySelectorAll(`[role=grid]:not([${MARK}])`))
    if (grid.matches(LIST) || grid.querySelector('[role=row][aria-hidden=true]')) grid.setAttribute(MARK, '')
  for (const row of document.querySelectorAll(LIST + ' [role=row]')) align(row)
  hideNumbers()
  for (const grid of document.querySelectorAll(LIST)) {
    const list = listOf(grid.querySelector('[role=row]'))
    if (!list || lists.has(list)) continue
    adapt(list)
    redraw(list)
  }
  // The component lets go of its element when it is removed.
  for (const list of lists) if (!list._outerRef) lists.delete(list)
}
const observer = new MutationObserver(update)

mountModule('compact', () => {
  on = true
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  observer.observe(document.body, {
    childList: true,
    characterData: true,
    subtree: true,
  })
  for (const list of lists) list.forceUpdate()
  update()
  return () => {
    on = false
    observer.disconnect()
    CSS.highlights.delete(HIDDEN)
    for (const grid of document.querySelectorAll(`[${MARK}]`)) grid.removeAttribute(MARK)
    widths.clear()
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet)
    for (const list of lists) if (list._outerRef) list.forceUpdate()
  }
})
