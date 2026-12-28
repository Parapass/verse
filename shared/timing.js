// What is lit at a moment in the song: lines, words and interlude dots.
import { clamp } from './util.js'

/** When `row` finishes: like Apple Music, the whole line completes a little
 *  (`early` ms) before its synced end, never losing more than a third of a
 *  short line, or with `all` leaving it only SHORTEST. Interludes keep their
 *  timing. */
export function lineEnd(row, early, all = false) {
  if (row.gap || !Number.isFinite(row.until)) return row.until
  const span = row.until - row.start
  return row.until - Math.min(early / 1000, all ? Math.max(0, span - SHORTEST) : span / 3)
}
const SHORTEST = 0.1

/** Indices of the lines whose vocals are still sounding, plus the most
 *  recently started line, which stays live through instrumental gaps.
 *  `until` is when that next changes, so callers can skip work before it. */
export function liveLines(rows, t, early, all) {
  const live = []
  let latest = -1
  let until = Infinity
  rows.forEach((row, i) => {
    if (row.start > t) {
      until = Math.min(until, row.start)
      return
    }
    if (latest < 0 || row.start >= rows[latest].start) latest = i
    const end = lineEnd(row, early, all)
    if (t < end) {
      live.push(i)
      until = Math.min(until, end)
    }
  })
  if (latest >= 0 && !live.includes(latest)) live.push(latest)
  live.sort((a, b) => a - b)
  return { live, until }
}

/** Each word's sung percentage (`fill`) and glow (`bloom`) at `t`, passed to
 *  `paint(word, fill, bloom)`. When the line finishes early (lineEnd), words
 *  keep their synced timing and only the tail speeds up: the last stretch
 *  before the synced end (twice the early time) is compressed so the line
 *  completes at the early end, like Apple Music. The end is the whole line's,
 *  so a part that is over before it keeps its timing, unless `all` is set:
 *  then the lead and each background part finish early on their own. */
export function wordStates(words, t, row, next, { early, all, glow, duration: trackLength }, paint) {
  if (!words.length) return
  const lineUntil = Number.isFinite(row.until) ? row.until : (next ?? trackLength)
  const { start, until } = all ? { start: words[0].at, until: words.at(-1).end ?? lineUntil ?? Infinity } : row
  const finish = lineEnd({ start, until }, early, all)
  const span = until - start
  const cut = Number.isFinite(span) && span > 0 ? until - finish : 0
  const tail = Math.max(start, until - 2 * cut)
  const squeeze = cut > 0 ? (finish - tail) / (until - tail) : 1
  const time = (x) => (x <= tail ? x : tail + (Math.min(x, until) - tail) * squeeze)
  words.forEach((word, i) => {
    const synced = word.end ?? words[i + 1]?.at ?? lineUntil
    const at = time(word.at)
    const end = Math.max(at + 0.01, Math.min(time(synced), finish))
    const duration = end - at
    const fill = clamp((100 * (t - at)) / Math.max(0.01, duration), 0, 100)
    const held = glow && duration >= 0.48
    const bloom = held ? Math.min(1, duration - 0.25) * clamp(Math.min((t - at) / 0.22, (end - t) / 0.23), 0, 1) : 0
    paint(word, fill, bloom)
  })
}

/** Interlude dots light up one by one across the break, then the group
 *  swells and shrinks away just before the next line. */
export function interludeState(row, t) {
  const length = row.until - row.start
  const progress = clamp((t - row.start) / Math.max(0.01, length - 0.6), 0, 1)
  const left = row.until - t
  return {
    lit: [0, 1, 2].map((i) => clamp(progress * 3 - i, 0, 1).toFixed(3)),
    out: (left > 0.6
      ? 1
      : left > 0.35
        ? 1 + 0.15 * (1 - (left - 0.35) / 0.25)
        : clamp(left / 0.35, 0, 1) * 1.15
    ).toFixed(3),
  }
}
