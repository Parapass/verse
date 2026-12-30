// Translations and songwriters for lyrics that come without them: Apple's, which
// lrc.red serves as TTML by ISRC, and Deezer's own.
import { parseTTML } from './ttml.js'

/** Who asks, as lrc.red wants to know: https://lrc.red. */
export const CLIENT_ID = 'Verse (+https://github.com/Parapass; 59424861+Parapass@users.noreply.github.com)'

const comparable = (text) =>
  String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]/gu, '')

/** The text of a row's background vocals. */
const backing = (row) => [row.bg, ...(row.stack || [])].map((part) => part?.text || '').join(' ')

/** English words that only have a capital when they start a sentence. Those that
 *  are also names, such as Will, May and Grace, are left out, as is I. */
const PLAIN = new Set(
  `a an the this that these those it he she we you they me him her us them my your his its our their mine yours
  who what when where why how which whose and or but nor so yet if because as than though although while until since
  unless in on at by for from to of off with without within into onto over under above below between behind before
  after through across around against along among beyond near toward towards up down out inside outside about like
  is are was were am be been being do does did have has had can could would should might must shall
  not no none nothing nobody never always ever now then there here again still just only even also maybe perhaps too
  very more most less all any some every each everything everyone everybody something someone somebody anything anyone
  nowhere everywhere somewhere another other both one two three many much few today tonight tomorrow yesterday
  let come go get give take make tell say look see hear feel know think want need love hate keep leave stay stop wait
  run walk dance sing cry die live dream remember forget try find lose hold turn put bring call ask show believe
  don't didn't can't cannot couldn't wouldn't shouldn't gonna gotta wanna ain't let's please yes yeah
  isn't aren't wasn't weren't doesn't haven't hasn't hadn't won't`.split(/\s+/),
)

/** `text` as the rest of a sentence: without its capital if it starts with a
 *  plain word, also as in "It's", "They'll" and "What're". */
const goingOn = (text) => {
  const first = text.match(/^\p{Lu}[\p{Ll}'’]*(?=[\s,.!?…;:]|$)/u)?.[0]
  const word = first?.toLowerCase().replace(/’/g, "'")
  const plain = word && (PLAIN.has(word) || PLAIN.has(word.replace(/'(s|ll|re|ve|d)$/, '')))
  return plain ? text[0].toLowerCase() + text.slice(1) : text
}

/** Translations of lines that follow each other, as one. A comma goes between
 *  two that would run together: the first ends without punctuation and the next
 *  starts anew, with a capital. Scripts with other commas keep the space. */
const joined = (parts) =>
  parts.reduce((all, part) => {
    const open = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}]['"’”)]?$/u.test(all)
    if (open && /^['"‘“¿¡]*[\p{Lu}\p{N}]/u.test(part)) return all + ', ' + goingOn(part)
    // After a comma of its own the sentence goes on too.
    return all + ' ' + (/,$/.test(all) ? goingOn(part) : part)
  })

const translated = (rows) => !!rows?.some((row) => row.translation)

/** `rows` with the translations in `found`, which may come from another service
 *  that splits the lines differently. A row takes the translation of the line
 *  with its text, of all the lines it is made of, or of the line it begins; the
 *  rest of that line gets none. A row written otherwise takes the closest line
 *  within a second that no other row has. A translation that only repeats its
 *  line, as Deezer has for "Oh, oh", is left out. */
export function addTranslations(rows, found) {
  const lines = found
    .map((row) => ({ ...row, key: comparable(row.text), full: comparable(row.text + backing(row)) }))
    .sort((a, b) => a.at - b.at)
  lines.forEach((line, i) => (line.until = lines[i + 1]?.at ?? Infinity))
  const taken = new Set()
  const closest = (at, list) =>
    list.reduce((best, line) => (best && Math.abs(best.at - at) <= Math.abs(line.at - at) ? best : line), null)

  /** The lines that `row` says, or null when none has its words. */
  function linesOf(row, until) {
    const key = comparable(row.text)
    const full = comparable(row.text + backing(row))
    if (!full) return []
    const same = closest(
      row.at,
      lines.filter((line) => line.key && [line.key, line.full].some((text) => text === key || text === full)),
    )
    if (same) return [same]
    const parts = lines.filter(
      (line) => line.key && line.at > row.at - 1 && line.at < until - 0.3 && full.includes(line.key),
    )
    const length = (list) => list.reduce((sum, line) => sum + line.key.length, 0)
    // The same words may be sung again nearby: only as many as the row has.
    while (length(parts) > full.length) {
      const [first, last] = [parts[0], parts.at(-1)]
      if (Math.abs(first.at - row.at) > Math.abs(last.at - row.at)) parts.shift()
      else parts.pop()
    }
    if (length(parts) >= full.length / 2) return parts
    const whole = lines.find((line) => line.at < row.at + 1 && line.until > row.at && line.full.includes(key || full))
    return whole ? (taken.has(whole) ? [] : [whole]) : null
  }

  const matches = rows.map((row, i) => {
    const match = linesOf(row, rows[i + 1]?.at ?? Infinity)
    match?.forEach((line) => taken.add(line))
    return match
  })
  return rows.map((row, i) => {
    const near = () =>
      closest(
        row.at,
        lines.filter((line) => !taken.has(line) && Math.abs(line.at - row.at) < 1),
      )
    const match = matches[i] || [near()].filter(Boolean)
    const parts = match.map((line) => line.translation?.trim()).filter(Boolean)
    const translation = parts.length ? joined(parts) : ''
    const repeats = [comparable(row.text), comparable(row.text + backing(row))].includes(comparable(translation))
    return translation && !repeats ? { ...row, translation } : row
  })
}

/** `data` with the translations `found` (below) added when it has none, plus
 *  the songwriters when it has none of those. The settings `translations` and
 *  `deezerTranslations` say what is wanted. `lrcRed` names what came from
 *  lrc.red, which is to be credited. */
export function withLrcRed(data, found, { translations = true, deezerTranslations = true } = {}) {
  if (!data.rows?.length) return data
  if (!deezerTranslations && data.source === 'deezer' && translated(data.rows)) {
    data = { ...data, rows: data.rows.map((row) => ({ ...row, translation: undefined })) }
  }
  if (!found) return data
  const want = translations && !translated(data.rows)
  const rows = want ? addTranslations(data.rows, found) : data.rows
  const writers = data.writers?.length ? data.writers : found.writers || []
  const lrcRed =
    data.lrcRed ||
    (want && !found.deezer && translated(rows)
      ? 'Translation'
      : writers.length && !data.writers?.length
        ? 'Songwriters'
        : undefined)
  return { ...data, rows, writers, lrcRed }
}

/** lrc.red's answer { status, text } as lyrics of their own (sources.js), without
 *  rows when it has none. Syncs that a model made are not Apple's. */
export function lrcRedLyrics({ status, text }, parse = parseTTML) {
  if (status !== 200 && status !== 404) throw Error('HTTP ' + status)
  if (status === 404 || /<tt\b[^>]*\bbyModel="true"/.test(text)) return { rows: [] }
  const found = parse(text)
  // One in another language is only used if Deezer has none: see find() below.
  const rows = found.map((row) => (found.foreign ? { ...row, translation: '' } : row))
  return { rows, writers: found.writers || [], source: 'apple_music', lrcRed: 'Lyrics' }
}

/** Finds translations by ISRC. `load(isrc)` asks lrc.red and resolves to
 *  { status, text }. When that has none in the user's language, `deezer(id)`
 *  resolves to Deezer's lyrics, or null when it could not be asked. Each song is
 *  asked for once, misses included but failures not. The last 32 answers stay at
 *  hand (null for a miss), so that lyrics can use them at once; the lyrics cache
 *  keeps them for longer. */
export function createTranslations(load, deezer = async () => ({ rows: [] }), parse = parseTTML) {
  const requests = new Map()
  const settled = new Map()

  /** What there is, and whether everyone needed for it has answered. */
  async function find(isrc, id) {
    const red = await load(isrc)
      .then(({ status, text }) => {
        if (status !== 200 && status !== 404) throw Error('HTTP ' + status)
        return status === 200 ? parse(text) : null
      })
      .catch(() => undefined)
    if (translated(red) && !red.foreign) return { rows: red, sure: true }
    const own = id ? await deezer(id).catch(() => null) : { rows: [] }
    const rows = translated(own?.rows)
      ? Object.assign([...own.rows], { writers: red?.writers || [], deezer: true })
      : red || null
    return { rows, sure: red !== undefined && !!own }
  }

  const known = {
    has: (isrc) => settled.has(isrc),
    get: (isrc) => settled.get(isrc),
    remember(isrc, rows) {
      settled.delete(isrc)
      settled.set(isrc, rows)
      if (settled.size > 32) settled.delete(settled.keys().next().value)
    },
    /** Ask again next time. An answer still on its way is dropped. */
    forget(isrc) {
      settled.delete(isrc)
      requests.delete(isrc)
    },
    /** Ask for everything again, as after a setting changed. */
    clear() {
      settled.clear()
      requests.clear()
    },
    /** The rows, or null without an answer or a translation. `id` is Deezer's. */
    ask(isrc, id) {
      if (!/^[A-Z0-9]{12}$/.test(isrc)) return Promise.resolve(null)
      if (settled.has(isrc)) return Promise.resolve(settled.get(isrc))
      if (!requests.has(isrc)) {
        const request = find(isrc, id)
          .then(({ rows, sure }) => {
            if (requests.get(isrc) !== request) return null
            if (sure) known.remember(isrc, rows)
            return rows
          })
          .finally(() => requests.get(isrc) === request && requests.delete(isrc))
        requests.set(isrc, request)
      }
      return requests.get(isrc)
    },
  }
  return known
}
