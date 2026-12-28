// The copyright lines at the end of an album page (module `copyright`).
//
// Deezer shows what the label sent, often without saying which line is which.
// Each line gets its symbol: © for the release and its artwork, ℗ for the
// recording.
import { mountModule } from './core/modules.js'

// Deezer always has both paragraphs, in this order. One without a text is empty.
const NOTICE = 'catalog-legal-notice'
const SYMBOLS = ['©', '℗']

// How labels write the symbols themselves.
const RELEASE = /^(©|\(c\)|c(?= \d{4}))\s*/i
const RECORDING = /^(℗|\(p\)|p(?= \d{4}))\s*/i
const JOINER = /^(&|\/|,|\+|and\b)\s*/i

// The word goes only with a symbol or a year: "Copyright Control" is a name.
const WORD = /^copyright\s*(?=©|℗|\([cp]\)|\d{4})/i

/** Split the symbols off the start of a line. */
function readSymbols(line) {
  let text = line.trim().replace(WORD, '')
  let release = false
  let recording = false

  while (true) {
    // "&" and the like count only between two symbols.
    const next = release || recording ? text.replace(JOINER, '') : text

    if (RELEASE.test(next)) {
      release = true
      text = next.replace(RELEASE, '')
    } else if (RECORDING.test(next)) {
      recording = true
      text = next.replace(RECORDING, '')
    } else {
      return { text, both: release && recording }
    }
  }
}

/** The line with its symbol in front, once, however the label wrote it. */
export function withSymbol(line, symbol) {
  const { text, both } = readSymbols(line)
  if (!text) return ''

  // Some labels put both in one line.
  return both ? `© & ℗ ${text}` : `${symbol} ${text}`
}

mountModule('copyright', () => {
  // Kept up to date by the browser, so looking at it often costs nothing.
  const notices = document.getElementsByClassName(NOTICE)
  /** What Deezer wrote and what is shown instead, by text node. */
  const changed = new Map()

  function label(node, symbol) {
    // Already done, unless Deezer has put another album's text there.
    if (changed.get(node)?.shown === node.nodeValue) return

    const text = node.nodeValue
    const shown = withSymbol(text, symbol)
    if (!shown) return

    changed.set(node, { text, shown })
    node.nodeValue = shown
  }

  function sync() {
    // Forget the pages that were left.
    for (const node of changed.keys()) {
      if (!node.isConnected) changed.delete(node)
    }

    for (const notice of notices) {
      const lines = notice.querySelectorAll(':scope > p')
      if (lines.length !== SYMBOLS.length) continue

      lines.forEach((line, i) => {
        const node = line.firstChild
        if (node?.nodeType === Node.TEXT_NODE) label(node, SYMBOLS[i])
      })
    }
  }

  function restore() {
    for (const [node, { text, shown }] of changed) {
      if (node.nodeValue === shown) node.nodeValue = text
    }
  }

  // Called after Deezer changes the page and before that is drawn, so a line
  // is never seen without its symbol.
  const observer = new MutationObserver(sync)
  observer.observe(document.body, { childList: true, characterData: true, subtree: true })
  sync()

  return () => {
    observer.disconnect()
    restore()
  }
})
