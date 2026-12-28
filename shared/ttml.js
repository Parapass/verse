// TTML files, imported by hand or from lrc.red, as Verse rows.
import { finite } from './util.js'

/** Parse a TTML document into lyric rows. Lead and background (x-bg)
 *  vocals are kept apart; leaf spans with a begin time become words. */
export function parseTTML(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('Unsupported XML declaration.')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.documentElement.localName !== 'tt' || doc.querySelector('parsererror')) {
    throw Error('Invalid TTML document.')
  }

  function seconds(raw) {
    if (!raw) return NaN
    const value = raw.trim()
    const unit = value.match(/^([\d.]+)(ms|s|m|h)$/)
    if (unit) return Number(unit[1]) * { ms: 0.001, s: 1, m: 60, h: 3600 }[unit[2]]
    if (!/^(?:\d+:){0,2}\d+(?:\.\d+)?$/.test(value)) return NaN
    return value.split(':').reduce((total, part) => 60 * total + Number(part), 0)
  }
  const attr = (node, name) => [...node.attributes].find((a) => a.localName === name)?.value
  const begin = (node) => seconds(attr(node, 'begin'))
  const end = (node) => seconds(attr(node, 'end')) || begin(node) + seconds(attr(node, 'dur'))
  const isLeaf = (node) => Number.isFinite(begin(node)) && !node.querySelector('[begin]')

  // Text between word spans (usually a space) joins the preceding word.
  const newGroup = () => ({ text: '', words: [] })
  function addWord(node, group) {
    group.words.push({ at: begin(node), end: end(node), index: group.text.length })
    group.text += node.textContent.replace(/\s+/g, ' ')
  }
  function finishGroup({ text, words }, fallbackEnd) {
    const prefix = text.slice(0, words[0]?.index || 0).trimStart()
    words.forEach((word, i) => {
      word.text = text.slice(word.index, words[i + 1]?.index ?? text.length)
      if (i === 0 && !prefix) word.text = word.text.trimStart()
      if (i === words.length - 1) word.text = word.text.trimEnd()
      if (!Number.isFinite(word.end) || word.end <= word.at) {
        word.end = words[i + 1]?.at || fallbackEnd || undefined
      }
      delete word.index
    })
    return { text: text.trim(), words, prefix }
  }

  // Apple's TTML keeps translations apart from the lines, in the head:
  // <iTunesMetadata><translations><translation xml:lang="en">
  // <text for="L1">…</text>, keyed by each line's itunes:key. Prefer the
  // user's language, else the first. Background parts are left out.
  const translated = new Map()
  const sets = [...doc.getElementsByTagNameNS('*', 'translation')].filter(
    (node) => node.parentElement?.localName === 'translations',
  )
  const language = navigator.language.slice(0, 2).toLowerCase()
  const mine = sets.find((node) => (attr(node, 'lang') || '').toLowerCase().startsWith(language))
  const chosen = mine || sets[0]
  for (const text of chosen ? chosen.getElementsByTagNameNS('*', 'text') : []) {
    const copy = text.cloneNode(true)
    for (const span of copy.querySelectorAll('*')) if (/x-bg/.test(attr(span, 'role') || '')) span.remove()
    const value = copy.textContent.replace(/\s+/g, ' ').trim()
    if (attr(text, 'for') && value) translated.set(attr(text, 'for'), value)
  }

  const bodies = [...doc.getElementsByTagNameNS('*', 'body')]
  const parsed = []
  for (const p of doc.getElementsByTagNameNS('*', 'p')) {
    if (!p.parentElement?.closest('body') && !bodies.some((body) => body.contains(p))) continue
    const lead = newGroup()
    // Each x-bg span is its own background part, shown on its own row
    // under the line, as Spicy Lyrics and Apple Music do.
    const backs = []
    let translation = ''

    function walk(node, into) {
      if (node.nodeType === Node.TEXT_NODE) {
        into.text += node.data.replace(/\s+/g, ' ')
        return
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return
      const role = attr(node, 'role') || ''
      if (/translation/.test(role)) {
        if (into === lead) translation = node.textContent.trim()
        return
      }
      if (/romanization|transliteration/.test(role)) return
      if (/x-bg/.test(role) && into === lead) {
        const back = { ...newGroup(), from: begin(node), to: end(node) }
        if (isLeaf(node)) addWord(node, back)
        else for (const child of node.childNodes) walk(child, back)
        backs.push(back)
        return
      }
      if (node.localName === 'br') into.text += '\n'
      else if (isLeaf(node)) addWord(node, into)
      else for (const child of node.childNodes) walk(child, into)
    }
    for (const child of p.childNodes) walk(child, lead)

    const lineEnd = Number.isFinite(end(p)) ? end(p) : undefined
    const main = finishGroup(lead, lineEnd)
    const [bg, ...stack] = backs
      .filter((back) => back.text.trim())
      .map((back) => {
        const group = finishGroup(back, Number.isFinite(back.to) ? back.to : lineEnd)
        const starts = finite([back.from, ...group.words.map((w) => w.at)])
        const ends = finite([back.to, ...group.words.map((w) => w.end)])
        return {
          ...group,
          at: starts.length ? Math.min(...starts) : undefined,
          end: ends.length ? Math.max(...ends) : undefined,
        }
      })
    const at = [begin(p), main.words[0]?.at, bg?.at].find(Number.isFinite)
    if (!Number.isFinite(at) || !(main.text || bg)) continue
    const opposite = /^v2/.test(attr(p, 'agent') || '')
    translation ||= translated.get(attr(p, 'key')) || ''
    parsed.push({ at, end: lineEnd, ...main, bg, ...(stack.length && { stack }), translation, opposite })
  }
  if (!parsed.length) {
    throw Error('No timed lines found. Choose a TTML file with timed paragraphs or spans.')
  }
  // Its translation, if any, is in another language than the user's.
  parsed.foreign = !!chosen && !mine
  // Apple's TTML lists songwriters in the head: <songwriters><songwriter>.
  parsed.writers = [...doc.getElementsByTagNameNS('*', 'songwriter')]
    .map((node) => node.textContent.trim())
    .filter(Boolean)
    .slice(0, 40)
  return parsed.sort((a, b) => a.at - b.at)
}
