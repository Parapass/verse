// Where synced lyrics come from, in the order the user wants, and which are used.

/** The sources by the names that settings keep, with what they are. */
export const SOURCES = {
  spicy: ['Spicy Lyrics', 'Made by its community.'],
  apple: ['Apple Music', 'Through Spicy Lyrics, or else lrc.red.'],
  deezer: ['Deezer', 'Its own lyrics.'],
}
const ALL = Object.keys(SOURCES)

/** Which of the sources lyrics are from. What Spicy Lyrics has from elsewhere
 *  counts with Apple Music. */
export const sourceKind = ({ source }) =>
  source === 'deezer' ? 'deezer' : source === 'spicy_lyrics' ? 'spicy' : 'apple'

/** All sources in the user's order: `sources` as "spicy,apple,deezer". */
export function allSources({ sources }) {
  const listed = String(sources || '').split(',')
  return [...new Set([...listed, ...ALL])].filter((kind) => ALL.includes(kind))
}
export const isSourceOn = ({ sourcesOff }, kind) =>
  !String(sourcesOff || '')
    .split(',')
    .includes(kind)
/** Those to use. `first` is what the user prefers for one song, also when off. */
export function sourcesFor(config, first) {
  const on = allSources(config).filter((kind) => isSourceOn(config, kind) && kind !== first)
  return ALL.includes(first) ? [first, ...on] : on
}

/** The lyrics from the first source in `order` that has them.
 *
 *  `spicy(wanted)` asks Spicy Lyrics for those kinds, best first, and resolves to
 *  what lookup() gives; with none wanted it only finds the song's Spotify ID.
 *  `apple()` and `deezer()` resolve to lyrics, without rows when there are none,
 *  or to null when they could not be asked. Each is asked once, when needed.
 *
 *  Spicy Lyrics failing never keeps the others away, and when it takes longer
 *  than `wait`, `early` gets Deezer's to show meanwhile. What stands in for an
 *  answer that failed is `partial`, so that it isn't kept (see cache.js).
 *
 *  When nobody has a sync, the answer may have the text only, as `lines`. */
export async function chooseLyrics({ order, spicy, apple, deezer, early, wait = 4000, findId = true }) {
  const once = (ask) => {
    let answer
    return () => (answer ??= Promise.resolve(ask()).catch(() => null))
  }
  const askDeezer = once(deezer)
  const askApple = once(async () => (apple ? apple() : { rows: [] }))
  const wanted = order.filter((kind) => kind !== 'deezer')
  let answer = null

  async function askSpicy() {
    if (answer) return
    let answered = false
    const timer = setTimeout(async () => {
      const own = order.includes('deezer') && (await askDeezer())
      // A copy, since drawing changes rows.
      if (!answered && own?.rows.length) early({ ...JSON.parse(JSON.stringify(own)), partial: true, early: true })
    }, wait)
    const data = await spicy(wanted)
    answered = true
    clearTimeout(timer)
    answer = data
  }
  const fromSpicy = (kind) => (answer?.rows?.length && sourceKind(answer) === kind ? answer : null)

  /** What another source has, with what Spicy Lyrics told about the song. */
  async function complete(data, kind) {
    if (!answer) {
      if (!wanted.length || !findId) return { ...data, spotify: '' }
      early({ ...JSON.parse(JSON.stringify(data)), partial: true, early: true, sure: true })
      const { spotify } = (await spicy([])) || {}
      return { ...data, ...(spotify !== undefined && { spotify }) }
    }
    const better = wanted.some((each) => order.indexOf(each) < order.indexOf(kind))
    return {
      ...data,
      ...(answer.spotify !== undefined && { spotify: answer.spotify }),
      ...(better && answer.unkeyed && { unkeyed: true }),
      ...(better && (answer.failed || answer.partial) && { partial: true }),
    }
  }

  /** The preferred source could not be asked: do not keep another's. */
  let missed = false
  const kept = (data) => (missed && !data.partial ? { ...data, partial: true } : data)

  for (const kind of order) {
    if (kind === 'deezer') {
      const own = await askDeezer()
      if (own?.rows.length) return kept(await complete(own, kind))
      missed ||= !own && kind === order[0]
      continue
    }
    if (kind === 'apple' && !fromSpicy(kind)) {
      const own = await askApple()
      if (own?.rows.length) return kept(await complete(own, kind))
      missed ||= !own && kind === order[0]
    }
    await askSpicy()
    if (fromSpicy(kind)) return kept(answer)
  }

  if (!order.length) return { message: 'All lyrics sources are off. Turn one on in Verse settings, under Lyrics.' }
  const data = answer || { missing: true }
  const usesDeezer = order.includes('deezer')
  if (data.unkeyed || (data.failed && data.message)) return data
  if (usesDeezer && !(await askDeezer()))
    return { ...data, message: 'Can’t load lyrics right now. Check your connection, then retry.' }
  const message = data.failed
    ? 'No synced lyrics found for this song.'
    : usesDeezer && wanted.length
      ? 'No synced lyrics on Spicy Lyrics or Deezer.'
      : 'No synced lyrics from the sources you use.'
  return { ...data, message }
}
