// Turns looked-up lyrics into rows ready to draw. Nothing here touches the page.
import { finite } from './util.js'

// Some syncs use full-width punctuation (？！，) in Latin-script lines, and
// some split trailing punctuation into its own syllable, which then gets a
// space before it. In lines without CJK text, map full-width forms to ASCII
// and attach lone punctuation to the preceding word.
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/
const TRAILING_PUNCTUATION = /^[?!.,;:…)\]}”’]+\s*$/
const narrow = (text) =>
  text.replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, ' ')

export function tidyPunctuation(group) {
  const words = group.words || []
  if (CJK.test((group.text || '') + words.map((w) => w.text).join(''))) return
  // A word joiner keeps a dash on the line of the word it cuts off ("par—"),
  // since browsers may otherwise wrap just before it.
  const join = (text) => text.replace(/([^\s\u2060])(?=[—–])/g, '$1\u2060')
  group.text = join(narrow(group.text || '').replace(/\s+([?!.,;:…)\]}”’])/g, '$1'))
  if (group.prefix) group.prefix = narrow(group.prefix)
  words.forEach((word, i) => {
    word.text = join(narrow(word.text))
    if (i > 0 && TRAILING_PUNCTUATION.test(word.text)) {
      words[i - 1].text = words[i - 1].text.replace(/\s+$/, '')
    }
    if (i > 0 && /^[—–]/.test(word.text) && /\S$/.test(words[i - 1].text)) word.text = '\u2060' + word.text
  })
}

/** A line is live from its first lead or background syllable until its
 *  last one ends. Without end times it runs until the next line starts. */
export function timeRow(row, i, list) {
  row.words ||= []
  const parts = [row.bg, ...(row.stack || [])].filter(Boolean)
  const ends = finite([row.end, row.words.at(-1)?.end, ...parts.flatMap((part) => [part.end, part.words?.at(-1)?.end])])
  row.start = Math.min(...finite([row.at, ...parts.flatMap((part) => [part.at, part.words?.[0]?.at])]))
  row.until = ends.length ? Math.max(...ends) : (list[i + 1]?.at ?? Infinity)
}

// Instrumental breaks of at least this long show Apple Music style
// interlude dots, as do the intro and empty (instrumental) lines.
const INTERLUDE_MIN = 4

/** Insert interlude rows into the gaps between sung lines. */
export function withInterludes(list) {
  const out = []
  let sungUntil = 0
  for (const row of list) {
    const empty = !row.text && !row.bg?.text && !row.words.length
    if (empty) {
      // An instrumental marker from the source: a break until the next line.
      const next = list[list.indexOf(row) + 1]
      const until = Math.min(row.until, next ? next.start : Infinity)
      if (Number.isFinite(row.start) && Number.isFinite(until)) out.push({ gap: true, start: row.start, until })
      continue
    }
    if (Number.isFinite(row.start) && row.start - sungUntil >= INTERLUDE_MIN && !out.at(-1)?.gap) {
      out.push({ gap: true, start: sungUntil, until: row.start })
    }
    out.push(row)
    if (Number.isFinite(row.until)) sungUntil = Math.max(sungUntil, row.until)
    else if (Number.isFinite(row.start)) sungUntil = Math.max(sungUntil, row.start)
  }
  // The dots are on the side of whoever sings next, or sang last.
  out.forEach((row, i) => {
    if (row.gap) row.opposite = !!(out.slice(i).find((next) => !next.gap) || out[i - 1])?.opposite
  })
  return out
}

/** A copy of `row` with its bracketed parts, wherever they are, moved into
 *  background vocals under it: "Too many flows (yeah), like the '80s (say
 *  what?)" becomes "Too many flows, like the '80s" over "yeah, say what?".
 *  They keep their order and word timing. Rows that already have background
 *  vocals, or are nothing but brackets, are returned as they are, and so are
 *  brackets that are part of a word, like "girl(s)". */
export function bracketsAsBackground(row) {
  if (row.gap || row.bg?.text || !row.text?.includes('(')) return row
  const spoken = /[\p{L}\p{N}]/u
  const stop = /[,;:.!?…]["'”’]*$/
  const timed = !!row.words?.length
  const source = timed ? row.words : [{ text: row.text }]
  const full = source.map((word) => word.text).join('')

  const groups = []
  let depth = 0
  for (const { 0: part, index } of full.matchAll(/\([^()]+\)|[()]/g)) {
    if (part.length === 1) depth += part === '(' ? 1 : -1
    const until = index + part.length
    if (part.length < 3 || depth > 0 || !spoken.test(part)) continue
    const glued = spoken.test(full[index - 1] || '') || spoken.test(full[until] || '')
    const inside = full.slice(0, index).trim() && full.slice(until).trim()
    if (glued && (inside || /^\(\p{Script=Latin}{1,3}\)$/u.test(part))) continue
    groups.push({ from: index, until, words: [] })
  }

  // Cut each word (or the whole line) where a group starts or ends.
  const lead = []
  let position = 0
  let cut = null
  for (const word of source) {
    const runs = []
    const end = position + word.text.length
    while (position < end) {
      const group = groups.find((g) => g.until > position)
      const within = group && group.from <= position
      const to = Math.min(end, within ? group.until : (group?.from ?? end))
      runs.push({ group: within ? group : null, text: full.slice(position, to), from: position })
      position = to
    }
    // One timing cannot be shared between the line and its background.
    if (timed && runs.filter((run) => spoken.test(run.text)).length > 1) return row
    for (const { group, text, from } of runs) {
      const into = group ? group.words : lead
      const last = into.at(-1)
      let rest = group ? text.replace(/[()]/g, '') : text
      if (group) cut = group
      else if (cut) {
        // The line closes up where the group was, with one punctuation mark.
        const [mark] = rest.match(/^(["'”’\]]*\s*[,;:.!?…]+["'”’]*|["'”’\]]+(?=\s|$))?/)
        rest = rest.slice(mark.length).trimStart()
        if (last) {
          const inner = cut.words.map((w) => w.text).join('')
          const before = last.text.trimEnd()
          const own = mark.trim() || (/,\s*$/.test(inner) && spoken.test(full.slice(from)) ? ',' : '')
          last.text = before + (stop.test(before) ? own.replace(/[,;:.!?…\s]/g, '') : own) + ' '
        }
        cut = null
      }
      if (spoken.test(rest)) into.push({ ...word, text: rest })
      else if (into.length) into.at(-1).text += rest
    }
  }
  if (!groups.length || !lead.length) return row
  lead[0].text = lead[0].text.trimStart()
  lead.at(-1).text = lead.at(-1).text.trimEnd()
  if (full.trimEnd().length === groups.at(-1).until) lead.at(-1).text = lead.at(-1).text.replace(/[,;]$/, '')

  // One background line. Parts that end in a mark of their own, as in
  // "say what?", need no comma before the next.
  const starts = []
  let text = ''
  groups.forEach(({ words }, i) => {
    words[0].text = words[0].text.replace(/^[\s,;]+/, '')
    words.at(-1).text = words.at(-1).text.replace(/[\s,;:]+$/, '')
    if (i < groups.length - 1) words.at(-1).text += /[.!?…]["'”’]*$/.test(words.at(-1).text) ? ' ' : ', '
    starts.push(text.length)
    text += words.map((word) => word.text).join('')
  })
  const words = timed ? groups.flatMap((group) => group.words) : []
  const ends = finite(words.map((word) => word.end))
  return {
    ...row,
    text: lead.map((word) => word.text).join(''),
    words: timed ? lead : [],
    prefix: '',
    bg: {
      text,
      words,
      starts,
      prefix: '',
      at: words[0]?.at,
      end: ends.length ? Math.max(...ends) : undefined,
    },
  }
}

/** A copy of `row` without the brackets around each background part,
 *  as Apple's TTML writes them: "(You've grown sick …)", or "(wa,) (wa)". The parts
 *  are already shown as background vocals, so Apple Music drops them too. */
export function unwrapBackground(row) {
  if (!row.bg && !row.stack) return row
  return { ...row, bg: row.bg && unwrapPart(row.bg), stack: row.stack?.map(unwrapPart) }
}

// Line syncs from Musixmatch (Apple's) and Deezer's own start background
// vocals in either case. Community syncs and local TTML are kept as written.
const CAPITALIZED = ['apple_music', 'deezer']
// Words that are surely not names, for what follows a comma.
const COMMON = new Set(
  (
    'a ah ain’t all and are baby but can come do don’t for from get go got ha hey how if in is it it’s just ' +
    'let let’s like look mm my no not now of oh okay on ooh or put said say she so that that’s the they this to too ' +
    'uh wait we what when where who why with woah yeah yee yes you your'
  ).split(' '),
)
const firstWord = (text) => (text.match(/^[\p{L}\p{M}'’]+/u)?.[0] || '').replace(/'/g, '’')
/** The words a song also writes in lower case. */
const lowerWords = (rows) =>
  new Set(rows.flatMap((row) => (row.text || '').replace(/'/g, '’').match(/(?<![\p{L}’])\p{Ll}[\p{L}\p{M}’]*/gu) || []))

/** A copy of `row` with the first letter of each background part in upper
 *  case, and what brackets were joined from in the case its place asks for:
 *  "Say what? What?", but "Too many flows, say what?". Rows and parts with
 *  word timing are left as written. */
export function capitalizeBackground(row, lower = COMMON) {
  if (row.words?.length || !(row.bg || row.stack)) return row
  const upper = (text) => text.replace(/^[^\p{L}\p{N}]*\p{L}/u, (start) => start.toUpperCase())
  const capitalize = (part) => {
    if (!part?.text || part.words?.length) return part
    const text = (part.starts || [0]).map((from, i, all) => {
      const piece = part.text.slice(i ? from : 0, all[i + 1])
      if (!i || !/,\s*$/.test(part.text.slice(0, from))) return upper(piece)
      const word = firstWord(piece)
      const plain = word.toLowerCase()
      const common = word.slice(1) === plain.slice(1) && (COMMON.has(plain) || lower.has(plain))
      return common ? piece[0].toLowerCase() + piece.slice(1) : piece
    })
    return { ...part, text: text.join('') }
  }
  return { ...row, bg: capitalize(row.bg), stack: row.stack?.map(capitalize) }
}

export function unwrapPart(bg) {
  // One bracketed group or several, "(wa,) (wa)", with nothing outside them.
  if (!/^\s*(\([^()]*\)\s*)+$/.test(bg?.text || '')) return bg
  const strip = (text) => text.replace(/\)(?=\()/g, ' ').replace(/[()]/g, '')
  const words = (bg.words || []).map((word, i, all) => {
    // Groups written without a space between them still need one.
    const joined = word.text.endsWith(')') && all[i + 1]?.text.startsWith('(')
    return { ...word, text: strip(word.text) + (joined ? ' ' : '') }
  })
  return { ...bg, text: strip(bg.text).trim(), prefix: strip(bg.prefix || ''), words }
}

/** Rows ready to draw: with `brackets`, those in lines become background
 *  vocals and line syncs' background vocals start with a capital. Also
 *  punctuation tidied, lines timed and interludes added. */
export function prepare(data, { brackets }) {
  let rows = data.rows || []
  if (brackets) rows = rows.map(bracketsAsBackground)
  rows = rows.map(unwrapBackground)
  if (brackets && CAPITALIZED.includes(data.source)) {
    const lower = lowerWords(rows)
    rows = rows.map((row) => capitalizeBackground(row, lower))
  }
  for (const row of rows) {
    tidyPunctuation(row)
    if (row.bg) tidyPunctuation(row.bg)
    for (const part of row.stack || []) tidyPunctuation(part)
  }
  rows.forEach((row, i, list) => timeRow(row, i, list))
  return withInterludes(rows)
}
