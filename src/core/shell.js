// Verse's own elements, in a shadow root on Deezer's page.
import { h } from '../../shared/util.js'
import { icon, iconButton } from './icons.js'

export const host = h('div', { id: 'verse-root' })
document.body.append(host)
export const root = host.attachShadow({ mode: 'open' })
export const $ = (selector) => root.querySelector(selector)

// Whitespace between tags is stripped so layout matches compact markup.
root.innerHTML = `
  <section hidden>
    <div id="grip" role="separator" tabindex="0" aria-label="Resize Now Playing"
      aria-orientation="vertical" title="Drag to resize · Double-click to reset"></div>
    <div id="wash"></div>
    <canvas id="warp"></canvas>
    <header>
      <b>Now Playing</b>
      <div id="fullSource"></div>
      <div id="sync">
        ${iconButton('refetch', 'Refetch lyrics')}
        ${iconButton('remove', 'Remove imported lyrics and refetch')}
        ${iconButton('import', 'Import TTML')}
      </div>
      ${iconButton('settings', 'Verse settings')}
      ${iconButton('expand', 'Switch lyrics view')}
      ${iconButton('close', 'Close')}
    </header>
    <main>
      <article><img alt=""><h2></h2><p></p></article>
      <div id="card">
        <div id="heading"><button id="preview">Lyrics</button><div id="source"></div></div>
        <div id="verify" hidden><p role="status">Click the box so the lyrics can load.</p><div></div></div>
        <div id="lines"></div>
        <button id="resume" hidden>Follow lyrics</button>
      </div>
      <div id="credits"></div>
    </main>
  </section>

  <dialog id="prefs" aria-label="Verse settings">
    <header><b>Verse settings</b><button class="exit" aria-label="Close settings">${icon('close')}</button></header>
    <nav><div></div></nav>
    <div id="fields"></div>
  </dialog>
`
  .replace(/>\s+</g, '><')
  .replace(/\s+</g, '<')
  .trim()

const sheet = new CSSStyleSheet()
// renderer.cjs defines verseStyle (verse.css, panel.css) around the bundle.
sheet.replaceSync(verseStyle)
root.adoptedStyleSheets = [sheet]

export const panel = $('section')

for (const button of root.querySelectorAll('.exit')) {
  button.onclick = () => button.closest('dialog').close()
}
/** Close a dialog when its backdrop is clicked. */
export function closeOnBackdrop(dialog) {
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    const inside =
      event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom
    if (!inside) dialog.close()
  })
}
