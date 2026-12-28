// Five top tracks on artist pages instead of four, and up to ten with Show more
// (tweak `top`). Deezer has more at hand there, and tells the list how many to draw.
import { findPart } from './core/deezer-parts.js'
import { mountModule } from './core/modules.js'

const THEIRS = 4
const SHOWN = 5
const MOST = 10

const sheet = new CSSStyleSheet()
sheet.replaceSync(`
  /* The box has the height of their four rows. */
  #page_naboo_artist .top-content:has(.verse-top) {
    height: auto !important;
  }
  .verse-top {
    &:not([data-open]) [role=row]:nth-child(n + ${SHOWN + 1}) {
      display: none !important;
    }
    & > button {
      margin-top: 8px;
      padding: 8px;
      border-radius: 4px;
      color: var(--tempo-colors-text-neutral-secondary-default, #a19fa4);
      font-size: 13px;
      font-weight: 550;
      &:hover {
        color: var(--tempo-colors-text-neutral-primary-default, #fff);
      }
      &:focus-visible {
        outline: 2px solid;
      }
    }
    &:not(:has([role=row]:nth-child(${SHOWN + 1}))) > button,
    &:not([data-open]) > button > :last-child,
    &[data-open] > button > :first-child {
      display: none;
    }
  }`)

let on = false
let timer = 0

function toggle({ currentTarget: button }) {
  const open = button.parentElement.toggleAttribute('data-open')
  button.setAttribute('aria-expanded', open)
}

/** React makes every element of the page with `jsx`, so that is where the list
 *  gets another number, and a button. Tries again until Deezer has loaded. */
function patch() {
  const react = findPart('.jsxs=', (part) => typeof part?.jsx === 'function' && typeof part.jsxs === 'function')
  if (!react) {
    timer = setTimeout(patch, 500)
    return
  }
  const { jsx, jsxs } = react
  if (jsx.verse) return
  react.jsx = (type, props, key) => {
    if (!on || props?.maxItemsToDisplay !== THEIRS) return jsx(type, props, key)
    const list = jsx(type, { ...props, maxItemsToDisplay: MOST })
    const labels = ['Show more', 'Show less'].map((text) => jsx('span', { children: text }, text))
    const button = jsxs('button', { type: 'button', 'aria-expanded': false, onClick: toggle, children: labels })
    // By artist, so that the next one's list starts closed.
    return jsxs('div', { className: 'verse-top', children: [list, button] }, props.id)
  }
  react.jsx.verse = true
}

mountModule('top', () => {
  on = true
  // It stays when switched off, for a list that is on the page.
  if (!document.adoptedStyleSheets.includes(sheet))
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  patch()
  return () => {
    on = false
    clearTimeout(timer)
  }
})
