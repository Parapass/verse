// When to look for new releases, and which of an artist's albums are new.

// The Line Islands are the first place where a day starts. In the US, albums come
// out at midnight in New York, and surprises often at noon.
const clock = (timeZone) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const NEW_YORK = clock('America/New_York')
const TIMES = [
  { clock: clock('Pacific/Kiritimati'), hour: 0 },
  { clock: NEW_YORK, hour: 0 },
  { clock: NEW_YORK, hour: 12 },
]
const DAY = 86400000
const EARLY = 2
// Regional releases have been seen to take 40 minutes to show up.
const LATE = 75

/** Whether it is around one of those times. */
export function isReleaseTime(now) {
  return TIMES.some(({ clock, hour }) => {
    const [hours, minutes] = clock.format(now).split(':').map(Number)
    const since = (hours * 60 + minutes - hour * 60 + 24 * 60) % (24 * 60)
    return since < LATE || since >= 24 * 60 - EARLY
  })
}

// How many albums to remember for each artist, and to ask for.
export const NEWEST = 20
const REMEMBERED = 60
const FRESH = 7 * DAY

/** Compare the newest albums of artists ({ artist: [{ id, date }, …] }) with
 *  the ids seen before. Gives the new ids. Of an artist's first list, those are
 *  the albums of the last days. Adds nothing to `seen`: see `remember`. */
export function findNew(lists, seen, now) {
  const found = new Set()
  for (const [artist, albums] of Object.entries(lists)) {
    const known = seen[artist]
    const isNew = ({ id, date }) => (known ? !known.includes(id) : Date.parse(date) > now - FRESH)
    for (const album of albums) if (isNew(album)) found.add(album.id)
  }
  return [...found]
}

/** `seen` with these lists added, without the ids in `except`. */
export function remember(lists, seen, except = []) {
  const next = { ...seen }
  for (const [artist, albums] of Object.entries(lists)) {
    const known = albums.map(({ id }) => id).filter((id) => !except.includes(id))
    next[artist] = [...new Set([...known, ...(seen[artist] || [])])].slice(0, REMEMBERED)
  }
  return next
}

/** Whether an album really came out lately. Labels also deliver old albums
 *  again, which then have a new id. A deluxe can have the first version's date
 *  in one place and its own in another, so the latest counts. */
export function isRecent(album, now) {
  const dates = [album.DIGITAL_RELEASE_DATE, album.PHYSICAL_RELEASE_DATE, album.ORIGINAL_RELEASE_DATE]
  const times = dates.map((date) => Date.parse(date)).filter(Number.isFinite)
  return !times.length || Math.max(...times) > now - 60 * DAY
}
