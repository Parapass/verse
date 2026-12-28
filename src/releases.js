// Album pages show when that version came out, and artist pages list deluxe and
// other later versions by it (module `releases`). The page asks for its lists
// 30 albums at a time, in Deezer's order. Verse asks for a whole list at once,
// corrects and sorts it, and hands it to the page in the parts it wanted.
import { handleFetch } from './core/fetch.js'
import { gateway } from './core/gateway.js'
import { mountModule } from './core/modules.js'
import { findVersions, releasedOn, versionDates } from './release-dates.js'

const API = 'https://pipe.deezer.com/api'
const QUERY = 'ArtistDiscographyByType'
const ALBUM_QUERY = 'AlbumFull'
// Deezer refuses more than about 110 at a time.
const PART = 100
const MOST_PARTS = 5

// The page waits for the dates, but not for long.
const PATIENCE = 2000

// ---------------------------------------------------------- the other dates

// They never change, so they are kept: { id: [date, …] }.
const STORAGE = 'verse.releases'
const MOST_KEPT = 3000

function readKept() {
  try {
    const kept = Object.entries(JSON.parse(localStorage.getItem(STORAGE)) || {})
    return new Map(kept.filter(([, dates]) => Array.isArray(dates)))
  } catch {
    return new Map()
  }
}
const known = readKept()
/** The dates of an album, if they are known: [physical, digital]. */
export const datesOf = (id) => known.get(id)

function keep() {
  for (const id of known.keys()) {
    if (known.size <= MOST_KEPT) break
    known.delete(id)
  }
  try {
    localStorage.setItem(STORAGE, JSON.stringify(Object.fromEntries(known)))
  } catch {}
}

const MIDNIGHT = 'T00:00:00.000Z'
const isDate = (date) => /^[12]\d{3}-\d\d-\d\d$/.test(date)

async function loadDates(id) {
  try {
    const album = await gateway('album.getData', { alb_id: id })
    if (String(album?.ALB_ID) !== id) return
    known.set(id, [album.PHYSICAL_RELEASE_DATE, album.DIGITAL_RELEASE_DATE].filter(isDate))
  } catch {}
}

/** Load the dates of these albums that aren't known yet. */
export async function learn(ids) {
  const missing = ids.filter((id) => !known.has(id))
  if (!missing.length) return

  const loading = Promise.all(missing.map(loadDates)).then(keep)
  await Promise.race([loading, new Promise((resolve) => setTimeout(resolve, PATIENCE))])
}

// ----------------------------------------------------------------- the list

/** Put the real dates in a list of edges, and sort it if it is by date. */
async function correct(edges, byDate) {
  const albums = edges.map(({ node }) => ({
    id: String(node.id),
    title: node.displayTitle || '',
    date: (node.releaseDate || '').slice(0, 10),
  }))
  const groups = findVersions(albums)
  await learn(groups.flat().map((album) => album.id))

  const changed = versionDates(groups, known)
  if (!changed.size) return edges

  const corrected = edges.map((edge) => {
    const date = changed.get(String(edge.node.id))
    return date ? { ...edge, node: { ...edge.node, releaseDate: date + MIDNIGHT } } : edge
  })
  if (!byDate) return corrected

  const time = (edge) => Date.parse(edge.node.releaseDate) || 0
  return corrected.sort((a, b) => time(b) - time(a))
}

// ----------------------------------------------------------- the album page

/** Deezer's answer for an album page, with the date of that version. */
async function answerAlbum(id, send) {
  const [response] = await Promise.all([send(), learn([id])])
  const date = releasedOn(known.get(id))
  if (!date || !response.ok) return response
  try {
    const answer = await response.clone().json()
    if (!answer.data?.album?.releaseDate) return response
    answer.data.album.releaseDate = date + MIDNIGHT
    return new Response(JSON.stringify(answer), { headers: { 'Content-Type': 'application/json' } })
  } catch {
    return response
  }
}

mountModule('releases', () => {
  /** Whole lists, by what was asked for. */
  const lists = new Map()

  /** Ask Deezer for all of a list. Null when that isn't possible. */
  async function loadList(request, init, send) {
    const edges = []
    let answer
    let cursor = null

    for (let i = 0; i < MOST_PARTS; i++) {
      const variables = { ...request.variables, nb: PART, cursor }
      const response = await send(API, { ...init, body: JSON.stringify({ ...request, variables }) })
      if (!response.ok) return null

      answer = await response.json()
      const albums = answer.data?.artist?.albums
      // An answer can have errors about single fields and still have the albums.
      if (!albums) return null

      edges.push(...albums.edges)
      if (!albums.pageInfo.hasNextPage) {
        const byDate = request.variables.order === 'RELEASE_DATE'
        return { answer, edges: await correct(edges, byDate) }
      }
      cursor = albums.pageInfo.endCursor
    }
    return null
  }

  /** The part of a list that the page asked for, as Deezer would answer. */
  function cut({ answer, edges }, cursor, count) {
    const start = cursor ? edges.findIndex((edge) => edge.cursor === cursor) + 1 : 0
    if (cursor && !start) return null

    const part = edges.slice(start, start + count)
    const { artist } = answer.data
    const pageInfo = {
      ...artist.albums.pageInfo,
      hasNextPage: start + count < edges.length,
      hasPreviousPage: start > 0,
      startCursor: part[0]?.cursor ?? null,
      endCursor: part.at(-1)?.cursor ?? null,
    }
    const albums = { ...artist.albums, edges: part, pageInfo }
    return { ...answer, data: { ...answer.data, artist: { ...artist, albums } } }
  }

  async function answer(request, init, send) {
    const { cursor, nb, ...rest } = request.variables
    const key = JSON.stringify(rest)

    try {
      if (!cursor) {
        lists.delete(key)
        const list = await loadList(request, init, send)
        if (list) lists.set(key, list)
      }
      const list = lists.get(key)
      const part = list && cut(list, cursor, nb)
      if (part) {
        return new Response(JSON.stringify(part), { headers: { 'Content-Type': 'application/json' } })
      }
    } catch (error) {
      // The page left before the answer came.
      if (init.signal?.aborted) throw error
    }
    return send()
  }

  return handleFetch((url, init, send) => {
    // Deezer may add a # with a number to the address.
    if (url.split('#')[0] !== API || typeof init?.body !== 'string') return
    if (![QUERY, ALBUM_QUERY].some((name) => init.body.includes(name))) return

    const request = JSON.parse(init.body)
    const album = String(request.variables?.albumId ?? '')
    if (request.operationName === ALBUM_QUERY && /^\d+$/.test(album)) return answerAlbum(album, send)
    if (request.operationName !== QUERY || !(request.variables?.nb > 0)) return
    // "Featured in" can be very long, and those are other artists' albums.
    if (!request.variables.roles?.includes('MAIN')) return
    return answer(request, init, send)
  })
})
