// The user's own profile (tweak `profile`): what Deezer knows about the account,
// which only they can see, and a button for a new picture. Deezer has that button
// on its Account page only.
import { h } from '../shared/util.js'
import { accountFacts, pictureUpload, withPicture } from './account.js'
import { icon } from './core/icons.js'
import { mountModule } from './core/modules.js'
import { say } from './core/notice.js'
import { HEADER, factGrid, factList, findStore, watchProfile } from './own-profile.js'

const COVER = '#page_profile [data-testid=user-cover]'
/** What Deezer's picture address has for "no picture". */
const NONE = 'd41d8cd98f00b204e9800998ecf8427e'
const SIZE = 1000

const sheet = new CSSStyleSheet()
sheet.replaceSync(`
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
  /** The new picture, and what it took the place of, while Deezer's page still has that. */
  let changed = null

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
        const account = header && profile.account(header)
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

  function show(header, account) {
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
    if (header.querySelector('.verse-account')) return
    // Before the listening time.
    factGrid(header).prepend(factList('verse-account', accountFacts(account)))
  }

  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  const profile = watchProfile(show, clear)

  return () => {
    stopped = true
    profile.stop()
    clear()
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet)
  }
})
