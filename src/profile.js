// The user's own profile (tweak `profile`): what Deezer knows about the account,
// which only they can see, and a button for a new picture. Deezer has that button
// on its Account page only.
import { h } from '../shared/util.js'
import { accountFacts, pictureUpload, withPicture } from './account.js'
import { pagePath } from './core/app.js'
import { gateway } from './core/gateway.js'
import { startListening } from './listening.js'
import { statFacts } from './play-stats.js'
import { icon } from './core/icons.js'
import { mountModule } from './core/modules.js'
import { say } from './core/notice.js'

const HEADER = '#page_profile .profile-header-info'
const COVER = '#page_profile [data-testid=user-cover]'
/** What Deezer's picture address has for "no picture". */
const NONE = 'd41d8cd98f00b204e9800998ecf8427e'
const SIZE = 1000
const RETRY = 3000

const sheet = new CSSStyleSheet()
sheet.replaceSync(`
  .verse-account {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 12px 24px;
    max-width: 560px;
    margin-top: 16px;
    font-size: 14px;
    & dt {
      color: var(--tempo-colors-text-neutral-secondary-default, #a19fa4);
      font-size: 12px;
    }
    & dd {
      margin: 0;
      color: var(--tempo-colors-text-neutral-primary-default, #fff);
      font-weight: 550;
    }
  }
  :has(> .verse-picture) {
    position: relative;
  }
  .verse-picture {
    position: absolute;
    right: 4%;
    bottom: 4%;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: var(--tempo-colors-background-neutral-secondary-default, #29282d);
    color: var(--tempo-colors-text-neutral-primary-default, #fff);
    box-shadow: 0 2px 8px #0006;
    cursor: pointer;
    &:hover {
      filter: brightness(1.2);
    }
    &:focus-visible {
      outline: 2px solid;
    }
    &:disabled {
      opacity: 0.5;
      cursor: progress;
    }
    & svg {
      width: 20px;
      height: 20px;
    }
  }`)

// ------------------------------------------------------------- the picture

/** A square JPEG from the middle of the picture. Drawing it again also leaves
 *  out what a photo says about where it was taken. */
async function square(file) {
  const image = await createImageBitmap(file)
  const side = Math.min(image.width, image.height)
  const size = Math.min(SIZE, side)
  const canvas = new OffscreenCanvas(size, size)
  const context = canvas.getContext('2d')
  // JPEG has no transparency, which would turn black.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, size, size)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size)
  image.close()
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
}

/** Deezer's store. It holds the account, and the top bar reads the picture from it. */
function findStore(element) {
  let fiber = element[Object.keys(element).find((key) => key.startsWith('__reactFiber'))]
  for (; fiber; fiber = fiber.return) {
    const store = fiber.memoizedProps?.store
    if (store?.getState && store.dispatch) return store
  }
}

async function upload(file, account) {
  let picture
  try {
    picture = await square(file)
  } catch {
    throw Error('This picture can’t be read. Try a JPEG or PNG.')
  }
  const body = new FormData()
  body.append('file', picture, 'picture.jpg')
  const response = await fetch(pictureUpload(account), { method: 'POST', body, signal: AbortSignal.timeout(60000) })
  const { results } = await response.json()
  if (!response.ok || !/^[0-9a-f]{32}$/.test(results)) throw Error('Deezer did not take the picture. Try another one.')
  return { old: account.USER.USER_PICTURE || NONE, next: results }
}

// ----------------------------------------------------------------- the page

mountModule('profile', () => {
  let stopped = false
  /** Only for when Deezer's store isn't found. */
  let asked = null
  let timer
  /** The new picture, and what it took the place of, while Deezer's page still has that. */
  let changed = null

  /** The account, or null while it is asked for. */
  function accountOf(element) {
    const user = findStore(element)?.getState().user
    if (Number(user?.USER?.USER_ID) > 0 && user.SESSION_ID) return user
    if (asked?.USER) return asked
    if (!asked) {
      asked = gateway('deezer.getUserData', {}).then(
        (data) => {
          asked = data
          if (!stopped) sync()
        },
        () => {
          timer = setTimeout(() => {
            asked = null
            if (!stopped) sync()
          }, RETRY)
        },
      )
    }
    return null
  }

  function showPicture() {
    for (const image of document.querySelectorAll(`img[src*="/images/user/${changed.old}/"]`)) {
      // Others without a picture have the same address.
      if (changed.old === NONE && !image.closest(COVER)) continue
      for (const name of ['srcset', 'src']) {
        const value = image.getAttribute(name)
        if (value) image.setAttribute(name, withPicture(value, changed.old, changed.next))
      }
    }
  }

  function choose({ currentTarget: button }) {
    const input = h('input', { type: 'file', accept: 'image/*' })
    input.onchange = async () => {
      const [file] = input.files
      if (!file) return
      button.disabled = true
      say('Uploading your picture…')
      try {
        const header = document.querySelector(HEADER)
        const account = header && accountOf(header)
        if (!account) throw Error('No account')
        changed = await upload(file, account)
        findStore(header)?.dispatch({ type: 'user/UPDATED_USER_PICTURE', picture: changed.next })
        if (!stopped) showPicture()
        say('Your picture was changed.', 4)
      } catch (error) {
        const known = error.message.startsWith('This picture') || error.message.startsWith('Deezer did')
        say(known ? error.message : 'Could not upload the picture. Try again.', 6)
      }
      button.disabled = false
    }
    input.click()
  }

  function clear() {
    for (const ours of document.querySelectorAll('.verse-account, .verse-picture')) ours.remove()
  }

  function sync() {
    const header = document.querySelector(HEADER)
    if (!header) return
    const account = accountOf(header)
    if (!account) return
    // The page goes from one profile to another without being made again.
    const id = /\/profile\/(\d+)/.exec(pagePath())?.[1]
    if (id !== String(account.USER.USER_ID)) return clear()

    if (changed) showPicture()
    // Beside the cover, which would cut it off, being round.
    const place = document.querySelector(COVER)?.parentElement
    if (place && !place.querySelector('.verse-picture')) {
      const label = 'Change your profile picture'
      const button = h('button', { type: 'button', class: 'verse-picture', title: label, 'aria-label': label })
      button.innerHTML = icon('pencil')
      button.onclick = choose
      place.append(button)
    }
    const list = header.querySelector('.verse-account')
    const stats = listening.stats()
    // Anew when there are other totals.
    const version = stats ? JSON.stringify(statFacts(stats)) : ''
    if (list?.dataset.stats !== version) {
      const facts = [...accountFacts(account), ...(stats ? statFacts(stats) : [])].map(([label, value, title = '']) =>
        h('div', { title }, h('dt', { textContent: label }), h('dd', { textContent: value })),
      )
      const next = h('dl', { class: 'verse-account', title: 'Only you can see this' }, ...facts)
      next.dataset.stats = version
      if (list) list.replaceWith(next)
      else header.append(next)
    }
  }

  const listening = startListening(() => stopped || sync())
  const observer = new MutationObserver(sync)
  observer.observe(document.body, { childList: true, subtree: true })
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  sync()

  return () => {
    stopped = true
    clearTimeout(timer)
    listening.stop()
    observer.disconnect()
    clear()
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet)
  }
})
