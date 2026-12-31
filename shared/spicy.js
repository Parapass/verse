// Spicy Lyrics: finding a song there, and its lyrics as Verse rows.
import { sourceKind } from './sources.js'
import { finite } from './util.js'

const MAX_LOOKUPS = 5

/** Spicy syllables → Verse words. A space follows each whole word. */
const syllables = (list) =>
  (Array.isArray(list) ? list : [])
    .filter((s) => s && typeof s.Text === 'string')
    .map((s, i, all) => ({
      at: s.StartTime,
      end: s.EndTime,
      text: s.Text + (s.IsPartOfWord || i === all.length - 1 ? '' : ' '),
    }))
// Background vocals arrive as separate groups per line. Each keeps its own
// row and syllable timing, as Spicy Lyrics shows them.
function backgroundPart(group) {
  if (!group || !(group.Syllables?.length || group.Text)) return undefined
  const words = syllables(group.Syllables)
  const text = (words.length ? words.map((w) => w.text).join('') : group.Text || '').trim()
  if (!text) return undefined
  const starts = finite([group.StartTime, ...words.map((w) => w.at)])
  const ends = finite([group.EndTime, ...words.map((w) => w.end)])
  return {
    at: starts.length ? Math.min(...starts) : undefined,
    end: ends.length ? Math.max(...ends) : undefined,
    text,
    words,
    prefix: '',
  }
}
const spotifyId = (...ids) => ids.find((id) => /^[a-zA-Z0-9]{22}$/.test(id || ''))
/** The ID in a link to a track on Spotify, a spotify: address or an ID by itself, else ''. */
export function spotifyTrack(text) {
  const link =
    /^(?:(?:https?:\/\/)?open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/|spotify:track:)?([a-zA-Z0-9]{22})(?:[/?#].*)?$/
  return (
    String(text || '')
      .trim()
      .match(link)?.[1] || ''
  )
}
/** The text of lyrics that have no times at all, with '' between verses. */
function unsyncedLines(body) {
  if (body.Type !== 'Static' || !Array.isArray(body.Lines)) return []
  const lines = body.Lines.map((line) => (typeof line?.Text === 'string' ? line.Text.trim() : ''))
  const first = lines.findIndex(Boolean)
  return first < 0 ? [] : lines.slice(first, lines.findLastIndex(Boolean) + 1)
}
/** Convert a Spicy Lyrics response body into Verse rows, or `lines` of text
 *  when it isn't synced. */
export function normalize(body) {
  const rows = []
  for (const line of body.Content || body.Lines || []) {
    if (line.Type === 'Interlude') continue
    const lead = line.Lead || line
    const words = syllables(lead.Syllables)
    const [bg, ...stack] = (Array.isArray(line.Background) ? line.Background : []).map(backgroundPart).filter(Boolean)
    const at = lead.StartTime ?? line.StartTime ?? words[0]?.at ?? bg?.at
    const text = words.length ? words.map((w) => w.text).join('') : lead.Text || line.Text || ''
    const end = lead.EndTime ?? line.EndTime
    if (Number.isFinite(at) && (text || bg))
      rows.push({
        at,
        end: Number.isFinite(end) ? end : undefined,
        text,
        words,
        prefix: '',
        bg,
        ...(stack.length && { stack }),
        opposite: !!line.OppositeAligned,
        translation: lead.TranslatedText || line.TranslatedText,
      })
  }
  const lines = rows.length ? [] : unsyncedLines(body)
  return {
    rows: rows.sort((a, b) => a.at - b.at),
    ...(lines.length && { lines }),
    writers: Array.isArray(body.SongWriters) ? body.SongWriters.filter((x) => typeof x === 'string' && x.trim()) : [],
    source: body.source,
    credits: body.UploadAttribution,
    spotify: body.ids?.spotify || body.id,
    message: rows.length ? '' : 'No synced lyrics on Spicy Lyrics.',
  }
}

const notFound = (error) =>
  error.status === 404 || error.code === 'lyrics_not_found' || error.code === 'track_not_found'

/** Search by title, artist and duration, then try up to five candidate IDs
 *  (exact matches, their recording variants, the Deezer ISRC). Community
 *  syncs win immediately; otherwise prefer Apple Music, then anything. `wanted`
 *  can turn that round or leave one out (sources.js); without any, only the
 *  song's Spotify ID is looked for.
 *  `client` has search(params) and getLyrics(id), which throw errors with a
 *  `status` or `code`. Only those in `messages` are worth telling the user,
 *  and only when Deezer has no lyrics either (bestLyrics). Without a sync the
 *  answer still has the song's Spotify ID as `spotify`, '' when not found, and
 *  the text as `lines` when that is there without times.
 *  `track.spotify` is a track the user picked instead: nothing is searched then, any
 *  sync of that track will do, and the answer has its ID as `link` too. */
export async function lookup(track, client, messages = {}, wanted = ['spicy', 'apple']) {
  const link = spotifyId(track.spotify)
  if (link) wanted = ['spicy', 'apple']
  let spotify = link
  /** Lyrics without times, for when nobody has a sync. */
  let unsynced
  /** Where to look, best first. */
  async function find() {
    const params = { title: track.title, artist: track.artist }
    if (track.duration > 0) params.duration = Number(track.duration)
    const isrc = String(track.isrc || '')
      .replace(/[- ]/g, '')
      .toUpperCase()
    const hasIsrc = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc)
    const results = (await client.search(params))?.results || []
    const compatible = (result) =>
      !track.duration || !result.duration || Math.abs(result.duration - track.duration) <= 2
    const exact = results.filter((result) => result.tier === 'exact' && compatible(result))
    const match = exact.find((result) => hasIsrc && result.ids?.isrc === isrc) || exact[0]
    const releases = match ? [match, ...exact.filter((result) => result !== match)] : []
    const choices = [...releases, ...releases.flatMap((result) => result.variants || []).filter(compatible)]
    const ids = [...new Set(choices.map((result) => result.id).filter((id) => /^[a-zA-Z0-9]{22}$/.test(id)))]
    const sameIsrc = results.find((result) => hasIsrc && result.ids?.isrc === isrc)
    spotify = spotifyId(ids[0], sameIsrc?.id) || ''
    if (hasIsrc && (!match || match.ids?.isrc !== isrc)) ids.splice(1, 0, isrc)
    return ids
  }
  try {
    const ids = link ? [link] : await find()
    if (!wanted.length) return { missing: true, message: '', spotify }
    /** Lower is better. Apple Music goes before others of its kind. */
    const rank = (data) => 2 * wanted.indexOf(sourceKind(data)) + !['spicy_lyrics', 'apple_music'].includes(data.source)
    let fallback
    for (const id of ids.slice(0, MAX_LOOKUPS)) {
      let body
      try {
        body = await client.getLyrics(id)
      } catch (error) {
        if (notFound(error)) continue
        // Not kept (see cache.js): the best sync may not have been reached.
        if (fallback) return { ...fallback, partial: true }
        throw error
      }
      if (!body) continue
      const data = normalize(body)
      data.spotify = link || spotifyId(data.spotify, id)
      if (link) data.link = link
      if (!wanted.includes(sourceKind(data))) continue
      if (!data.rows.length) {
        const { lines, writers, source, credits } = data
        if (lines) unsynced ??= { lines, writers, source, credits }
        continue
      }
      if (rank(data) === 0) return data
      if (!fallback || rank(data) < rank(fallback)) fallback = data
    }
    if (fallback) return fallback
    if (link)
      return { ...unsynced, missing: true, message: 'No synced lyrics for the linked Spotify track.', spotify, link }
    const message = !ids.length ? 'No exact track match on Spicy Lyrics.' : 'No sync found on Spicy Lyrics.'
    return { ...unsynced, missing: true, message, spotify }
  } catch (error) {
    const problem = error.code || error.status
    return {
      ...unsynced,
      failed: true,
      problem,
      message: messages[error.code] || messages[error.status] || '',
      spotify,
    }
  }
}
