// Numbers from mods, such as plays, beside the songs of any tracklist
// (`verse.addTrackNumbers`, docs/MODS.md). Verse only draws them: what they are and
// where they come from is up to the mod.
import { on, pagePath } from './core/app.js'
import { config } from './core/config.js'
import { isLocal } from './local-songs.js'
import { rowSongId } from './menus.js'

const NOTE = 'data-verse-number'
/** The same in short, for lists with little room. */
const SHORT = 'data-verse-number-short'
/** Marks lists with the column. Cheaper than :has(), which is checked again for
 *  every row that scrolls in. */
const MARK = 'data-verse-numbers'
/** The part of a row, and of the header above it, that lays out the columns. */
const COLUMNS = ':scope > :has(> [role=gridcell])'
const HEADER = ':scope > :has(> [role=columnheader])'
/** Pages without the column, which ask for nothing: search would use up what a
 *  source allows, and My MP3s has no song with a number. */
const WITHOUT = /\/(search|personal_song)\b/
/** Where the user can have the column: [setting, name, the pages]. The first that fits counts. */
const PLACES = [
  ['numbersAlbums', 'Albums', /\/album\//],
  ['numbersPlaylists', 'Playlists', /\/(playlist|smarttracklist)\//],
  ['numbersLoved', 'Favorite songs', /\/loved\b/],
  ['numbersArtists', 'Artist pages', /\/artist\//],
  ['numbersOther', 'Other lists', /^/],
]
const isWanted = (path) => !WITHOUT.test(path) && config[PLACES.find(([, , pages]) => pages.test(path))[0]]
/** Songs asked for at once, at most. */
const BATCH = 50

const sheet = new CSSStyleSheet()
// A column of its own after the title, spaced like Deezer's. Drawn with CSS, so
// React never meets an element it did not make.
sheet.replaceSync(`
  [role=grid][${MARK}] {
    container-type: inline-size;
  }
  [${NOTE}] > :first-child {
    order: -2;
  }
  [${NOTE}]::before {
    content: attr(${NOTE});
    order: -1;
    flex: 0 0 104px;
    margin-inline-start: 32px;
    overflow: hidden;
    color: var(--tempo-colors-text-neutral-secondary-default, #a19fa4);
    font-size: 14px;
    font-variant-numeric: tabular-nums;
    text-align: end;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  [${NOTE}]:has(> [role=columnheader])::before {
    font-size: 12px;
    font-weight: 500;
    text-transform: uppercase;
  }
  @container (width < 800px) {
    [${NOTE}]::before {
      content: attr(${SHORT});
      flex-basis: 48px;
      margin-inline-start: 16px;
    }
  }
  /* Playlists have more columns. The title keeps its room: the artist and album
     give up what the numbers take. */
  @container (800px <= width < 1200px) {
    [${NOTE}]:has(> :nth-child(6))::before {
      content: attr(${SHORT});
      flex-basis: 48px;
      margin-inline-start: 16px;
    }
  }
  @container (800px <= width < 1000px) {
    [${NOTE}]:has(> :nth-child(6)) > :is(:nth-child(2), :nth-child(3)) {
      max-width: 100px;
    }
  }
  @container (width < 340px) {
    [${NOTE}]::before {
      display: none;
    }
  }`)

const show = (value) => {
  if (typeof value !== 'number') return [String(value ?? '').slice(0, 40)]
  const short = value.toLocaleString(undefined, { notation: 'compact' })
  return [value.toLocaleString(), short]
}

/** Sources in use: { get, known }. `known` maps a song's ID to its text and
 *  that in short, or to '' while it is asked for and when there is none. */
const sources = new Set()

async function ask(source, ids) {
  // Slow sources can fill in a row without waiting for the rest of a playlist.
  const publish = (id, value) => {
    if (!sources.has(source) || !ids.includes(id)) return
    source.known.set(id, show(value))
    scheduleUpdate()
  }
  const found = await source.get(ids, publish)
  for (const id of ids) source.known.set(id, show(found instanceof Map ? found.get(id) : found?.[id]))
  if (sources.has(source)) update()
}

function write(element, text, short = text) {
  if (!element) return
  for (const [name, value] of [
    [NOTE, text],
    [SHORT, short],
  ]) {
    if ((element.getAttribute(name) || '') === value) continue
    if (value) element.setAttribute(name, value)
    else element.removeAttribute(name)
  }
}
const joined = (texts) => texts.filter(Boolean).join(' · ')

function update() {
  const used = sources.size > 0 && isWanted(pagePath())
  const rows = []
  for (const row of document.querySelectorAll('[role=row]')) {
    // The grey rows before a list has loaded get the column too, still empty.
    const loading = row.ariaHidden === 'true'
    const place = loading ? row : row.querySelector(COLUMNS)
    const id = !loading && place && rowSongId(row)
    if (place && (loading || id)) rows.push({ row, place, id })
  }
  // Ask first: what a source says right away is then in the first drawing.
  const wanted = new Set(used ? rows.map(({ id }) => id).filter((id) => id && !isLocal(id)) : [])
  for (const source of sources) {
    const missing = [...wanted].filter((id) => !source.known.has(id))
    for (const id of missing) source.known.set(id, [''])
    while (missing.length) ask(source, missing.splice(0, BATCH)).catch(source.failed)
  }
  // The column is there from the start and stays, so that nothing moves later.
  const label = numbersLabel()
  const lists = new Set()
  for (const { row, place, id } of rows) {
    lists.add(row.closest('[role=grid]') || row.parentElement)
    const texts = id ? [...sources].map(({ known }) => known.get(id) || ['']) : [[' ']]
    const text = joined(texts.map(([full]) => full))
    const short = joined(texts.map(([full, brief = full]) => (full === 'Loading…' ? '…' : brief)))
    write(place, used ? text || '-' : '', used ? short || '-' : '')
  }
  for (const list of lists) {
    list.toggleAttribute(MARK, used)
    write(list.querySelector(HEADER), used ? label || ' ' : '')
  }
}

let waiting = 0
function scheduleUpdate() {
  if (waiting) return
  waiting = setTimeout(() => {
    waiting = 0
    update()
  }, 100)
}
// Lists load and scroll in parts, and rows are used again for other songs. An
// observer runs before the browser draws, so the column comes with the rows.
const inList = ({ target, addedNodes }) =>
  (target.closest ? target : target.parentElement)?.closest('[role=grid], [role=row]') ||
  [...addedNodes].some((node) => node.matches?.('[role=row]') || node.querySelector?.('[role=row]'))
const observer = new MutationObserver((changes) => {
  if (changes.some(inList)) update()
})

on('config', () => sources.size && update())

/** What is above the column, or '' without one. */
export const numbersLabel = () => joined([...sources].map((source) => source.label))
/** Switches for where the column is, as settings; none while no mod has numbers. */
export const numberSettings = () => (sources.size ? PLACES.map(([key, label]) => ({ key, type: 'toggle', label })) : [])

/** `get(ids)` gives an object or Map from ID to number or text, or a promise of
 *  one. Each song is asked for once. `label` goes above the column. Returns a
 *  function that takes it away. */
export function addTrackNumbers(get, failed, label = '') {
  const source = { get, failed, label: String(label).slice(0, 20), known: new Map() }
  if (!sources.size) {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
    observer.observe(document.body, { childList: true, characterData: true, subtree: true })
  }
  sources.add(source)
  update()
  return () => {
    sources.delete(source)
    update()
    if (sources.size) return
    observer.disconnect()
    clearTimeout(waiting)
    waiting = 0
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet)
  }
}
