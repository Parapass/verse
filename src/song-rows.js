// The buttons of songs in tracklists (tweak `rows`): the heart next to the time,
// and no three dots, as a right-click opens the same menu.
import { mountModule } from './core/modules.js'

const BUTTONS = '[role=gridcell]:has([data-testid=title]) > :last-child > button'
const MENU = '[aria-haspopup=dialog]'
const TIME = '[role=gridcell]:has(> [data-testid=duration])'
const CLOCK = '[role=columnheader]:has([data-testid=ClockOutlinedIcon])'
/** Marks lists with songs. With :has() instead, the browser would check a whole
 *  list again for every row that scrolls in. */
const SONGS = 'data-verse-songs'
const GRID = `[role=grid][${SONGS}]`

const sheet = new CSSStyleSheet()
// The heart stays where React put it, and is only drawn elsewhere.
sheet.replaceSync(`
  /* Deezer has 32px between columns, too little for a heart. The header moves along. */
  ${GRID} {
    container-type: inline-size;
  }
  ${GRID} ${TIME},
  ${GRID} ${CLOCK} {
    margin-inline-start: 76px;
  }
  [role=row]:has([data-testid=duration]) {
    position: relative;
    anchor-scope: --verse-time;
    & ${TIME} {
      anchor-name: --verse-time;
    }
    & ${BUTTONS}:not(${MENU}) {
      position: absolute;
      position-anchor: --verse-time;
      inset: auto calc(anchor(left) + 14px) auto auto;
      align-self: anchor-center;
      margin: 0;
    }
  }
  /* Titles matter more in lists with little room. */
  @container (width < 480px) {
    ${GRID} ${TIME},
    ${GRID} ${CLOCK} {
      margin-inline-start: 48px;
    }
    [role=grid] [role=row] ${BUTTONS}:not(${MENU}) {
      margin-inline-end: -8px;
    }
  }
  /* Without Track menus the dots are the only way to the menu. It opens from
     them, so they are still there, and seen when reached with the keyboard. */
  html[data-verse-menu] [role=row] ${BUTTONS}${MENU} {
    position: absolute;
    opacity: 0;
    pointer-events: none;
    &:focus-visible {
      opacity: 1;
    }
  }`)

// Runs before the browser draws, so a list is never seen without its mark.
function mark() {
  for (const list of document.querySelectorAll(`[role=grid]:not([${SONGS}])`))
    if (list.querySelector('[data-testid=duration]')) list.setAttribute(SONGS, '')
}
const observer = new MutationObserver(mark)

mountModule('rows', () => {
  observer.observe(document.body, { childList: true, subtree: true })
  mark()
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  return () => {
    observer.disconnect()
    for (const list of document.querySelectorAll(`[${SONGS}]`)) list.removeAttribute(SONGS)
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet)
  }
})
