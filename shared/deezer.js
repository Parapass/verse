// Deezer's own synced lyrics, for when Spicy Lyrics has none or fails. How they
// are fetched differs: desktop asks from the page, Android from the app.
import { addTranslations } from './translations.js'

/** Asks for one song's lyrics, by Deezer's GraphQL API. The translation is in
 *  the language of the request (Accept-Language), or English without one in it,
 *  and null when the song is in that language itself. */
export const DEEZER_QUERY = `query Lyrics($id: String!) { track(trackId: $id) { lyrics { writers
  synchronizedLines { line lineTranslated milliseconds duration }
  synchronizedWordByWordLines { start end words { start end word } } } } }`

/** Convert Deezer's lyrics into Verse rows. Uses the timed words when Deezer
 *  has them for the whole song, otherwise the timed lines. */
export function normalizeDeezer(lyrics) {
  const list = (value) => (Array.isArray(value) ? value.filter(Boolean) : [])
  const lines = list(lyrics?.synchronizedLines).filter((x) => Number.isFinite(x.milliseconds) && x.line?.trim())
  const timed = list(lyrics?.synchronizedWordByWordLines)
    .map((x) => list(x.words).filter((w) => Number.isFinite(w.start) && w.word?.trim()))
    .filter((words) => words.length)
  // Words come without the spaces between them. Languages written without
  // spaces are told apart by the lines, which have them.
  const whole = lines.map((x) => x.line).join('\n')
  const joined = (a, b) => whole.includes(a + b) && !whole.includes(a + ' ' + b)
  const letters = (text) => text.replace(/\s/g, '').length
  const wordLetters = letters(timed.flatMap((words) => words.map((w) => w.word)).join(''))
  const rows =
    wordLetters && wordLetters >= letters(whole) * 0.8
      ? timed.map((source) => {
          const words = source.map(({ word, start, end }, i) => {
            const next = source[i + 1]?.word.trim()
            const text = word.trim() + (next && !joined(word.trim(), next) ? ' ' : '')
            return { at: start / 1000, end: end > start ? end / 1000 : undefined, text }
          })
          const text = words.map((w) => w.text).join('')
          return { at: words[0].at, end: words.at(-1).end, text, words, prefix: '' }
        })
      : lines.map(({ line, milliseconds: at, duration }) => {
          const end = duration > 0 ? (at + duration) / 1000 : undefined
          return { at: at / 1000, end, text: line.trim(), words: [], prefix: '' }
        })
  const writers = String(lyrics?.writers || '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
  const translations = lines.map((x) => ({
    at: x.milliseconds / 1000,
    text: x.line,
    translation: x.lineTranslated?.trim(),
  }))
  return { rows: addTranslations(rows, translations).sort((a, b) => a.at - b.at), writers, source: 'deezer' }
}

/** `ask`, but songs with lyrics are asked for only once a minute, as they may
 *  be wanted both for themselves and for their translations. */
export function askOnce(ask, keep = 60000) {
  const answers = new Map()
  return async (id) => {
    if (!answers.has(id)) {
      const answer = ask(id)
      const drop = () => answers.get(id) === answer && answers.delete(id)
      answers.set(id, answer)
      answer.then((data) => (data?.rows.length ? setTimeout(drop, keep).unref?.() : drop()), drop)
    }
    // A copy, since drawing changes rows.
    return JSON.parse(JSON.stringify(await answers.get(id)))
  }
}

/** The best lyrics there are: from Spicy Lyrics (`spicy`, a promise), or else
 *  Deezer's, which `ask` gets (null when Deezer could not be asked). Spicy
 *  failing never keeps Deezer's away, and when it takes longer than `wait`,
 *  `early` gets Deezer's to show meanwhile. What stands in for a failed answer
 *  is `partial`, so that it isn't kept (see cache.js). Deezer's keep the Spotify
 *  ID that Spicy Lyrics found. */
export async function bestLyrics(ask, spicy, early, wait = 4000) {
  let asked = null
  const deezer = () => (asked ??= ask().catch(() => null))
  let answered = false
  const timer = setTimeout(async () => {
    const own = await deezer()
    // A copy, since drawing changes rows.
    if (!answered && own?.rows.length) early({ ...JSON.parse(JSON.stringify(own)), partial: true, early: true })
  }, wait)
  const data = await spicy
  answered = true
  clearTimeout(timer)
  if (data.rows?.length || !(data.missing || data.unkeyed || data.failed)) return data
  const own = await deezer()
  if (own?.rows.length)
    return {
      ...own,
      ...(data.spotify !== undefined && { spotify: data.spotify }),
      ...(data.unkeyed && { unkeyed: true }),
      ...(data.failed && { partial: true }),
    }
  if (data.unkeyed || (data.failed && data.message)) return data
  if (!own) return { ...data, message: 'Can’t load lyrics right now. Check your connection, then retry.' }
  const message = data.failed ? 'No synced lyrics found for this song.' : 'No synced lyrics on Spicy Lyrics or Deezer.'
  return { ...data, message }
}
