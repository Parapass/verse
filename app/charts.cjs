// Only fetch fixed metadata endpoints. Never accept a URL from the page.
let nextPage = 0
const artistId = /^[a-zA-Z0-9]{22}$/
const entities = { amp: '&', quot: '"', apos: "'", '#x27': "'", lt: '<', gt: '>', nbsp: ' ' }
function decode(text) {
  return text.replace(
    /&(amp|quot|apos|#x27|lt|gt|nbsp|#\d{1,7});/g,
    (match, key) =>
      entities[key] ?? (Number(key.slice(1)) <= 0x10ffff ? String.fromCodePoint(Number(key.slice(1))) : match),
  )
}
async function readChart(id, request = fetch) {
  if (typeof id !== 'string') return null
  const page = /^listeners:([1-9]|1[0-9]|20)$/.exec(id)
  if (!page && id !== 'artists' && !artistId.test(id)) return null
  const file = page
    ? 'listeners' + (page[1] === '1' ? '' : page[1]) + '.html'
    : id === 'artists'
      ? 'artists.html'
      : 'artist/' + id + '_songs.html'
  const response = await request('https://kworb.net/spotify/' + file, {
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) return null
  const html = await response.text()
  const rows = []
  if (page || id === 'artists') {
    for (const [, artist, name] of html.matchAll(
      /href="(?:\/spotify\/)?artist\/([a-zA-Z0-9]{22})_songs\.html">([^\n]{1,300}?)<\/a>/g,
    )) {
      rows.push([decode(name), artist])
    }
    if (page) return { rows, more: html.includes('href="listeners' + (Number(page[1]) + 1) + '.html"') }
  } else {
    // The first numeric column is lifetime streams. The second is daily.
    const song =
      /href="https:\/\/open\.spotify\.com\/track\/[a-zA-Z0-9]{22}"[^>]*>([^\n]{1,300}?)<\/a><\/div><\/td>\s*<td>([\d,]+)<\/td>/g
    for (const [, title, total] of html.matchAll(song)) {
      const count = Number(total.replaceAll(',', ''))
      if (Number.isSafeInteger(count)) rows.push([decode(title), count])
    }
  }
  return rows
}

// The public artist page displays totals for a short list of popular
// tracks. Only read those visible rows. No player, session or audio requests.
function publicArtists(request) {
  let retryAt = 0
  const normalize = (name) => name.normalize('NFKC').replace(/[’‘]/g, "'").trim().replace(/\s+/g, ' ').toLowerCase()
  async function get(url, retry = true) {
    const response = await request(url, {
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { 'Accept-Language': 'en-US' },
    }).catch(() => null)
    if (retry && (!response || response.status >= 500)) {
      await new Promise((resolve) => setTimeout(resolve, 600))
      return get(url, false)
    }
    if (!response) return null
    if (response.status === 429 || response.status === 403) {
      retryAt = Date.now() + Math.max(60, Number(response.headers.get('retry-after')) || 0) * 1000
    }
    return response.ok ? response : null
  }
  return async (name) => {
    if (!name || name.length > 160 || Date.now() < retryAt) return null
    const params = new URLSearchParams({
      dataset: 'flaser381/spotify-avd',
      config: 'artists',
      split: 'train',
      query: name,
      length: '10',
    })
    const response = await get('https://datasets-server.huggingface.co/search?' + params)
    if (!response) return null
    const { rows } = await response.json()
    const matches = rows.map(({ row }) => row).filter((row) => normalize(row.artist_name) === normalize(name))
    if (matches.length !== 1 || !artistId.test(matches[0].artist_id)) return []
    const page = await get('https://open.spotify.com/artist/' + matches[0].artist_id)
    if (!page) return null
    const html = await page.text()
    const track =
      /id="listrow-title-track-spotify:track:[a-zA-Z0-9]{22}-\d+"[^>]*><span[^>]*>([^<]+)<\/span><\/p><\/span><div[^>]*><span[^>]*>([0-9,]+)<\/span>/g
    const counts = []
    for (const [, title, total] of html.matchAll(track)) {
      const count = Number(total.replaceAll(',', ''))
      if (Number.isSafeInteger(count) && count > 0) counts.push([decode(title), count])
    }
    return counts
  }
}

// Optional RapidAPI subscription. Keep the key and provider responses
// in the desktop process. Only a count, a miss or a status reaches the mod.
function createLookup(key, request) {
  const cache = new Map()
  let retryAt = 0
  let error
  return async (isrc) => {
    if (!key || !/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc)) return null
    const hit = cache.get(isrc)
    if (hit?.until > Date.now()) return hit.count
    if (Date.now() < retryAt) return error
    const host = 'spotify81.p.rapidapi.com'
    try {
      const response = await request('https://' + host + '/partner/track/count?isrc=' + isrc, {
        headers: { 'x-rapidapi-host': host, 'x-rapidapi-key': key },
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok && response.status !== 404) {
        error = { status: response.status }
        retryAt = Date.now() + Math.max(60, Number(response.headers.get('retry-after')) || 0) * 1000
        return error
      }
      const data = response.ok ? await response.json() : null
      if (data?.isrc && data.isrc.toUpperCase() !== isrc) return null
      const n = data?.streams
      const count = /^\d+$/.test(String(n)) && Number.isSafeInteger(Number(n)) ? Number(n) : null
      if (cache.size >= 2000) cache.delete(cache.keys().next().value)
      cache.set(isrc, { count, until: Date.now() + 3600000 })
      return count
    } catch {
      error = { status: 'offline' }
      retryAt = Date.now() + 60000
      return error
    }
  }
}

// A single outstanding request per page, with no timer or open port while
// idle. Navigation destroys the page's queue and its pending promise.
function install(page, enabled) {
  window.verseIsrcCounts = enabled
  const queue = []
  let wake
  window.versePlayChart = (id) =>
    new Promise((resolve) => {
      queue.push({ id, resolve })
      wake?.()
    })
  window.verseNextChart = async (owner, answer) => {
    if (owner !== page) return null
    if (answer !== undefined) queue.shift()?.resolve(answer)
    if (!queue.length) await new Promise((resolve) => (wake = resolve))
    wake = null
    return queue[0].id
  }
}

// One for the whole app, so that its token and albums are shared.
let streams
function albumStreams(song) {
  const { createStreams } = require('./streams.cjs')
  const { configDir } = require('./paths.cjs')
  streams ??= createStreams(fetch, { file: require('node:path').join(configDir(), 'play-counts.json') })
  return song[0] === 'upc' ? streams.album(song[1]) : streams.lookup(...song)
}
/** `spotify:ISRC:seconds:album`, or `spotify:upc:UPC` */
function parseSong(id) {
  const [, upc] = /^spotify:upc:(\d{12,14})$/.exec(id) || []
  if (upc) return ['upc', upc]
  const [, isrc, duration, album] = /^spotify:([A-Z0-9]{12}):(\d{1,5}):(.{0,300})$/.exec(id) || []
  return isrc ? [isrc, Number(duration), album] : null
}

async function attach(contents, request = fetch, key = process.env.VERSE_SPOTIFY81_KEY, spotify = albumStreams) {
  const lookup = createLookup(key, request)
  const popular = publicArtists(request)
  const run = (code) =>
    contents.executeJavaScript("location.origin === 'https://www.deezer.com' ? (" + code + ') : null')
  const page = ++nextPage
  await run('(' + install.toString() + ')(' + page + ',' + Boolean(key) + ')')
  let answer
  while (!contents.isDestroyed()) {
    const id = await run(`window.verseNextChart?.(${page}, ${JSON.stringify(answer)})`)
    if (typeof id !== 'string' || !id || contents.isDestroyed()) break
    if (id.startsWith('popular:')) answer = await popular(id.slice(8)).catch(() => null)
    else if (id.startsWith('spotify:')) {
      const song = parseSong(id)
      answer = song && (await Promise.resolve(spotify(song)).catch(() => null))
    } else if (id.startsWith('isrc:')) answer = await lookup(id.slice(5))
    else answer = await readChart(id, request).catch(() => null)
  }
}

module.exports = { attach, readChart }
