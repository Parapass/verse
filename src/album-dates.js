// The dates on album cards, such as Recently played on the home page, and on an
// album page that Deezer opened with (module `releases`). Deezer sends those
// inside the page itself, before Verse starts, so they are changed in place.
import { pagePath } from './core/app.js'
import { mountModule } from './core/modules.js'
import { dayBeforeMonth, releasedOn, writeDate } from './release-dates.js'
import { datesOf, learn } from './releases.js'

const CARD = '[data-testid=album_thumbnail]'
const AT_ONCE = 6
// Lists on artist and album pages have been corrected and sorted by releases.js.
// Search has many albums, too many to ask for each one's date.
const WITHOUT_CARDS = /\/(artist|album)\/\d+|\/search\b/

mountModule('releases', () => {
  /** What Deezer wrote and what is shown instead, by text node. */
  const changed = new Map()
  /** Albums asked for already, also those without an answer. */
  const asked = new Set()
  let waiting = []
  let running = 0
  let stopped = false
  // Which way round this account's dates are, once a day after the 12th tells.
  let dayFirst = new Intl.DateTimeFormat().formatToParts().find(({ type }) => type === 'day' || type === 'month')
  dayFirst = dayFirst?.type === 'day'

  const textNodes = (element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    const nodes = []
    while (walker.nextNode()) nodes.push(walker.currentNode)
    return nodes
  }
  /** Places with a date: [album id, text node]. */
  function find() {
    const found = []
    const add = (id, element) => {
      for (const node of textNodes(element)) if (writeDate(node.nodeValue, '2000-01-01')) found.push([id, node])
    }
    const page = /\/album\/(\d+)/.exec(pagePath())?.[1]
    if (page) for (const item of document.querySelectorAll('[data-testid=masthead] li')) add(page, item)
    if (WITHOUT_CARDS.test(pagePath())) return found
    for (const card of document.querySelectorAll(CARD)) {
      const id = /\/album\/(\d+)/.exec(card.querySelector('a[href*="/album/"]')?.getAttribute('href'))?.[1]
      // The date has a line of its own, unlike a title such as 7/11/21.
      if (id) for (const line of card.querySelectorAll(':scope > p')) if (!line.querySelector('a')) add(id, line)
    }
    return found
  }

  async function ask() {
    if (running >= AT_ONCE || stopped || !waiting.length) return
    running++
    await learn([waiting.shift()])
    running--
    if (stopped) return
    sync()
    ask()
  }

  function sync() {
    for (const node of changed.keys()) if (!node.isConnected) changed.delete(node)

    const places = find()
    for (const [, node] of places) {
      if (changed.get(node)?.shown !== node.nodeValue) dayFirst = dayBeforeMonth(node.nodeValue) ?? dayFirst
    }
    for (const [id, node] of places) {
      if (changed.get(node)?.shown === node.nodeValue && changed.get(node).id === id) continue
      const date = releasedOn(datesOf(id))
      if (!date) {
        if (!asked.has(id)) {
          asked.add(id)
          waiting.push(id)
          ask()
        }
        continue
      }
      const text = node.nodeValue
      const shown = writeDate(text, date, dayFirst)
      changed.set(node, { id, text, shown })
      if (shown !== text) node.nodeValue = shown
    }
  }

  // Called before a change is drawn, so a known date is right from the start.
  const observer = new MutationObserver(sync)
  observer.observe(document.body, { childList: true, characterData: true, subtree: true })
  sync()

  return () => {
    stopped = true
    waiting = []
    observer.disconnect()
    for (const [node, { text, shown }] of changed) if (node.nodeValue === shown) node.nodeValue = text
  }
})
