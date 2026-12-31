// A share button on every user's profile (tweak `profile`). Deezer has none there.
import { h } from '../shared/util.js'
import { pagePath } from './core/app.js'
import { icon } from './core/icons.js'
import { mountModule } from './core/modules.js'
import { say } from './core/notice.js'
import { HEADER } from './own-profile.js'

const LABEL = 'Copy link to profile'

const sheet = new CSSStyleSheet()
sheet.replaceSync(`
  .verse-share {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: var(--tempo-colors-background-neutral-secondary-default, #29282d);
    color: var(--tempo-colors-text-neutral-primary-default, #fff);
    cursor: pointer;
    &:hover {
      filter: brightness(1.2);
    }
    &:focus-visible {
      outline: 2px solid;
    }
    /* Beside Follow, which one's own profile doesn't have. */
    &:not(:first-child) {
      margin-inline-start: 12px;
    }
    /* On one's own picture, level with the button for a new one (profile.js). */
    &:has(+ .verse-picture) {
      position: absolute;
      left: 4%;
      bottom: 4%;
      margin: 0;
      box-shadow: 0 2px 8px #0006;
    }
    & svg {
      width: 20px;
      height: 20px;
    }
  }`)

const profileId = () => /\/profile\/(\d+)/.exec(pagePath())?.[1]

async function share() {
  try {
    await navigator.clipboard.writeText('https://www.deezer.com/profile/' + profileId())
    say('Link copied.', 3)
  } catch {
    say('Could not copy the link.', 5)
  }
}

mountModule('profile', () => {
  const button = h('button', { type: 'button', class: 'verse-share', title: LABEL, 'aria-label': LABEL })
  button.innerHTML = icon('share')
  button.onclick = share

  function sync() {
    const header = profileId() && document.querySelector(HEADER)
    if (!header) return button.remove()
    const change = document.querySelector('.verse-picture')
    if (change) {
      if (change.previousElementSibling !== button) change.before(button)
      return
    }
    // The row for Follow is there on every profile, if only empty.
    const row = header.parentElement.nextElementSibling || header
    if (row.lastElementChild !== button) row.append(button)
  }

  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  const observer = new MutationObserver(sync)
  observer.observe(document.body, { childList: true, subtree: true })
  sync()
  return () => {
    observer.disconnect()
    button.remove()
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet)
  }
})
