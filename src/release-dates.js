// When albums came out. Deezer has three dates for each: ORIGINAL, that of the
// first version, which its pages show, and PHYSICAL and DIGITAL. Verse shows the
// last two instead on album pages and for deluxe and other later versions in
// lists. The original keeps its place there: for an old album they are often the
// day Deezer received it.

const DAY = 86400000
// Deezer's date for versions of one album can differ a little.
const CLOSE = 31 * DAY

// Of these, Deezer's original date can also be far from that of the album.
const VERSION =
  /\b(deluxe|edition|version|expanded|extended|anniversary|bonus|remaster(ed)?|reissue|complete|super|platinum)\b/

const BRACKETS = /\s*[([][^()[\]]*[)\]]/g

const plain = (text) =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f'’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** "Abbey Road (2019 Mix)" → "abbey road", and whether that is all of it. */
function readTitle(title) {
  const base = plain(title.replace(BRACKETS, ''))
  const full = plain(title)
  return base ? { base, isPlain: base === full } : { base: full, isPlain: true }
}

/** Groups of albums that are versions of one, by title and shown date. Each
 *  album is { id, title, date }, with the date as YYYY-MM-DD. */
export function findVersions(albums) {
  const groups = []
  const read = albums
    .filter((album) => album.title && Date.parse(album.date))
    .map((album) => ({ ...album, ...readTitle(album.title), time: Date.parse(album.date) }))
    // "Fearless" comes before "Fearless (Deluxe)" and "Fearless Platinum Edition".
    .sort((a, b) => a.base.length - b.base.length || b.isPlain - a.isPlain)

  for (const album of read) {
    const group = groups.find(
      ([first]) =>
        (Math.abs(first.time - album.time) <= CLOSE || (first.isPlain && VERSION.test(plain(album.title)))) &&
        (album.base === first.base || album.base.startsWith(first.base + ' ')),
    )
    if (group) group.push(album)
    else groups.push([album])
  }
  return groups.filter((group) => group.length > 1)
}

/** The day an album itself came out, by its [physical, digital] dates without
 *  the missing ones. The digital date counts first. */
export const releasedOn = (dates) => dates?.at(-1) || ''

/** The versions with another date than Deezer shows: a Map from id to date.
 *  `dates` has the other dates Deezer knows, by id. */
export function versionDates(groups, dates) {
  const found = new Map()

  for (const group of groups) {
    const { base } = group[0]
    const isOriginal = (album) => album.isPlain && album.base === base

    // The one with nothing added to its title, or else the first to come out.
    let original = group.find(isOriginal)
    if (!original) {
      if (!group.every((album) => dates.has(album.id))) continue
      const own = (album) => releasedOn(dates.get(album.id)) || album.date
      original = group.reduce((first, album) => (own(album) < own(first) ? album : first))
    }

    for (const album of group) {
      if (album === original || isOriginal(album)) continue
      const own = releasedOn(dates.get(album.id))
      if (own && own !== album.date) found.set(album.id, own)
    }
  }
  return found
}

// -------------------------------------------------------- dates as Deezer writes them

/** "27/06/2022" or "2022. 06. 27." in parts, or null for any other text. */
function readDate(text) {
  const parts = /^(\s*)(\d{1,4})([./\-\s]{1,3})(\d{1,2})([./\-\s]{1,3})(\d{1,4})(\.?\s*)$/.exec(text)?.slice(1)
  if (!parts) return null
  const yearFirst = parts[1].length === 4
  return yearFirst !== (parts[5].length === 4) ? { parts, yearFirst } : null
}

/** Whether days come before months, or undefined when this date can't tell. */
export function dayBeforeMonth(text) {
  const date = readDate(text)
  if (!date || date.yearFirst) return undefined
  const [first, second] = [Number(date.parts[1]), Number(date.parts[3])]
  return first > 12 ? true : second > 12 ? false : undefined
}

/** `date` (YYYY-MM-DD) written the way `text` is, or '' if that is no date. */
export function writeDate(text, date, dayFirst = false) {
  const read = readDate(text)
  if (!read) return ''
  const { parts, yearFirst } = read
  const [year, month, day] = date.split('-')
  const values = yearFirst ? [year, month, day] : dayFirst ? [day, month, year] : [month, day, year]
  // "7/4/2022" has no zeros in front.
  const padded = [parts[1], parts[3], parts[5]].some((part) => part[0] === '0')
  const bare = !padded && [parts[1], parts[3], parts[5]].some((part) => part.length === 1)
  const [a, b, c] = bare ? values.map((value) => String(Number(value))) : values
  return parts[0] + a + parts[2] + b + parts[4] + c + parts[6]
}
