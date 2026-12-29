// Totals of what the user has listened to. Deezer gives none, only the history of
// recent plays. So Verse adds up that history, which has plays on other devices
// too, and what it timed itself here. Nothing here touches the page.

/** From here on a play counts, as on Deezer. The time counts from the start. */
const PLAYED = 30
/** A play in the history may be dated a little beside the same one timed here. */
const NEAR = 2 * 60000
/** Deezer has taken note of a play by then, or never does. */
const SETTLED = 2 * 3600000
const MAX_OPEN = 300

/** `open` are plays timed here that the history has not confirmed: { id, start, seconds }.
 *  `days` has [plays, seconds] by local date. The history counts up to `until`. Times are
 *  in milliseconds. */
export const newStats = (now) => ({ since: now, plays: 0, seconds: 0, until: 0, open: [], days: {} })

/** Saved totals, or null if they are none. Those of Verse 0.7.1 and before have no days;
 *  `undated` stays until merge() has found them in the history. */
export function readStats(text) {
  let stats
  try {
    stats = JSON.parse(text)
  } catch {}
  if (!Array.isArray(stats?.open)) return null
  return stats.days ? stats : { ...stats, days: {}, undated: true }
}

/** The local date, such as 2026-12-29. These sort by time. */
function dayOf(at) {
  const date = new Date(at)
  const two = (number) => String(number).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

function addDay(stats, at, seconds) {
  const day = (stats.days[dayOf(at)] ??= [0, 0])
  if (seconds >= PLAYED) day[0]++
  day[1] = Math.round((day[1] + seconds) * 1000) / 1000
}

function add(stats, at, seconds) {
  stats.seconds += seconds
  if (seconds >= PLAYED) stats.plays++
  addDay(stats, at, seconds)
}

/** The choices of time, with the days they have. */
const RANGES = {
  'All time': 0,
  'Last year': 365,
  'Last 6 months': 182,
  'Last 4 weeks': 28,
  'Last 2 weeks': 14,
  'Last 7 days': 7,
  Today: 1,
}
export const RANGE_NAMES = Object.keys(RANGES)

/** When a range begins, at midnight; 0 for all time. Today is one of its days. */
function startOf(range, now) {
  const days = RANGES[range]
  if (!days) return 0
  const date = new Date(now)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - days + 1).getTime()
}

export function totals(stats, range = 'All time', now = Date.now()) {
  const from = startOf(range, now)
  const all = { plays: 0, seconds: 0 }
  if (from) {
    const first = dayOf(from)
    for (const [day, [plays, seconds]] of Object.entries(stats.days)) {
      if (day < first) continue
      all.plays += plays
      all.seconds += seconds
    }
  } else {
    all.plays = stats.plays
    all.seconds = stats.seconds
  }
  for (const { start, seconds } of stats.open) {
    if (start < from) continue
    all.seconds += seconds
    if (seconds >= PLAYED) all.plays++
  }
  return all
}

/** Songs of the history as { id, at, seconds }, or [] when they have no dates.
 *  Nothing says which field has them: it is the one with a time in every song
 *  that goes from the latest to the oldest. Should another do that by chance, it
 *  is older, as nothing happens to a song in there after it was played. */
export function readHistory(songs, now) {
  const time = (value) => (/^\d{10}$/.test(value) && value * 1000 <= now + NEAR ? value * 1000 : 0)
  const isDate = (field) => {
    const times = songs.map((song) => time(song[field]))
    return times.every((at, i) => at && (!i || at <= times[i - 1])) && times[0] > times.at(-1)
  }
  const [field] = Object.keys(songs[0] || {})
    .filter(isDate)
    .sort((a, b) => songs[0][b] - songs[0][a])
  if (!field) return []
  return songs.map((song) => ({
    id: String(song.SNG_ID),
    at: time(song[field]),
    seconds: Number(song.DURATION) || 0,
  }))
}

/** Count what is new in the history. Leaves plays after `before` for later. */
export function merge(stats, history, before) {
  // A song played while the pages were asked for moves the others to the next one.
  const all = new Map(history.map((entry) => [entry.at + ' ' + entry.id, entry]))
  if (stats.undated && all.size) findDays(stats, [...all.values()])
  const news = [...all.values()].filter(({ at }) => at > stats.until && at < before)
  for (const { id, at, seconds } of news) {
    const same = stats.open.findIndex(
      (play) => play.id === id && at > play.start - NEAR && at < play.start + play.seconds * 1000 + NEAR,
    )
    // How long a song was heard elsewhere isn't known.
    add(stats, at, same < 0 ? seconds : stats.open.splice(same, 1)[0].seconds)
    stats.since = Math.min(stats.since, at)
  }
  for (const { at } of news) stats.until = Math.max(stats.until, at)
  settle(stats, (play) => play.start < stats.until - SETTLED)
}

/** The days of plays that were counted before Verse kept days. */
function findDays(stats, history) {
  for (const { at, seconds } of history) if (at <= stats.until) addDay(stats, at, seconds)
  delete stats.undated
  // Songs timed here count whole in the days. No range may have more than all time.
  const days = Object.values(stats.days)
  stats.plays = Math.max(
    stats.plays,
    days.reduce((sum, [plays]) => sum + plays, 0),
  )
  stats.seconds = Math.max(
    stats.seconds,
    days.reduce((sum, [, seconds]) => sum + seconds, 0),
  )
}

function settle(stats, isOver) {
  for (const play of stats.open.filter(isOver)) add(stats, play.start, play.seconds)
  stats.open = stats.open.filter((play) => !isOver(play))
}

/** Add a play timed here. Without a history, the oldest are counted as they are. */
export function record(stats, play) {
  stats.open.push(play)
  if (stats.open.length <= MAX_OPEN) return
  const last = stats.open[0]
  settle(stats, (other) => other === last)
  stats.until = Math.max(stats.until, last.start + NEAR)
}

/** [label, value, tooltip] for the profile. */
export function statFacts(stats, range = 'All time', now = Date.now()) {
  const { plays, seconds } = totals(stats, range, now)
  const from = Math.max(stats.since, startOf(range, now))
  const since = 'Counted since ' + new Date(from).toLocaleDateString('en', { dateStyle: 'medium' })
  return [
    ['Tracks played', plays.toLocaleString('en'), since],
    ['Minutes listened', Math.floor(seconds / 60).toLocaleString('en'), since],
  ]
}
