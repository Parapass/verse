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
 *  The history counts up to `until`. Times are in milliseconds. */
export const newStats = (now) => ({ since: now, plays: 0, seconds: 0, until: 0, open: [] })

function add(stats, seconds) {
  stats.seconds += seconds
  if (seconds >= PLAYED) stats.plays++
}

export function totals(stats) {
  const all = { plays: stats.plays, seconds: stats.seconds }
  for (const { seconds } of stats.open) add(all, seconds)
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
  const news = [...all.values()].filter(({ at }) => at > stats.until && at < before)
  for (const { id, at, seconds } of news) {
    const same = stats.open.findIndex(
      (play) => play.id === id && at > play.start - NEAR && at < play.start + play.seconds * 1000 + NEAR,
    )
    // How long a song was heard elsewhere isn't known.
    add(stats, same < 0 ? seconds : stats.open.splice(same, 1)[0].seconds)
    stats.since = Math.min(stats.since, at)
  }
  for (const { at } of news) stats.until = Math.max(stats.until, at)
  settle(stats, (play) => play.start < stats.until - SETTLED)
}

function settle(stats, isOver) {
  for (const play of stats.open.filter(isOver)) add(stats, play.seconds)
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
export function statFacts(stats) {
  const { plays, seconds } = totals(stats)
  const since = 'Counted since ' + new Date(stats.since).toLocaleDateString('en', { dateStyle: 'medium' })
  return [
    ['Tracks played', plays.toLocaleString('en'), since],
    ['Minutes listened', Math.floor(seconds / 60).toLocaleString('en'), since],
  ]
}
