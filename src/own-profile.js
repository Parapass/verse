// The user's own profile page, for the tweaks that add to it (profile.js, listening.js).
import { h } from '../shared/util.js'
import { pagePath } from './core/app.js'
import { gateway } from './core/gateway.js'

export const HEADER = '#page_profile .profile-header-info'
const RETRY = 3000

const sheet = new CSSStyleSheet()
sheet.replaceSync(`
  .verse-facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 12px 24px;
    max-width: 560px;
    margin: 16px 0 0;
    font-size: 14px;
    & dl {
      display: contents;
    }
    & dt {
      color: var(--tempo-colors-text-neutral-secondary-default, #a19fa4);
      font-size: 12px;
    }
    & dd {
      margin: 0;
      color: var(--tempo-colors-text-neutral-primary-default, #fff);
      font-weight: 550;
    }
  }`)
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]

/** A list of [label, value, tooltip]. Those of all tweaks share one grid (factGrid). */
export const factList = (name, facts) =>
  h(
    'dl',
    { class: name, title: 'Only you can see this' },
    ...facts.map(([label, value, title = '']) =>
      h('div', { title }, h('dt', { textContent: label }), h('dd', { textContent: value })),
    ),
  )

export function factGrid(header) {
  let grid = header.querySelector('.verse-facts')
  if (!grid) header.append((grid = h('div', { class: 'verse-facts' })))
  return grid
}

/** Deezer's store. It holds the account, and the top bar reads the picture from it. */
export function findStore(element) {
  let fiber = element[Object.keys(element).find((key) => key.startsWith('__reactFiber'))]
  for (; fiber; fiber = fiber.return) {
    const store = fiber.memoizedProps?.store
    if (store?.getState && store.dispatch) return store
  }
}

/** Runs `show(header, account)` whenever the user's own profile is there or changes, and
 *  `clear()` on the profiles of others. */
export function watchProfile(show, clear) {
  let stopped = false
  /** Only for when Deezer's store isn't found. */
  let asked = null
  let timer

  /** The account, or null while it is asked for. */
  function account(element) {
    const user = findStore(element)?.getState().user
    if (Number(user?.USER?.USER_ID) > 0 && user.SESSION_ID) return user
    if (asked?.USER) return asked
    if (!asked) {
      asked = gateway('deezer.getUserData', {}).then(
        (data) => {
          asked = data
          sync()
        },
        () => {
          timer = setTimeout(() => {
            asked = null
            sync()
          }, RETRY)
        },
      )
    }
    return null
  }

  function sync() {
    const header = !stopped && document.querySelector(HEADER)
    const user = header && account(header)
    if (!user) return
    // The page goes from one profile to another without being made again.
    const id = /\/profile\/(\d+)/.exec(pagePath())?.[1]
    if (id === String(user.USER.USER_ID)) show(header, user)
    else clear()
  }

  const observer = new MutationObserver(sync)
  observer.observe(document.body, { childList: true, subtree: true })
  sync()
  return {
    account,
    sync,
    stop() {
      stopped = true
      clearTimeout(timer)
      observer.disconnect()
    },
  }
}
