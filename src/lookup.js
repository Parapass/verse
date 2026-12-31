// Asks for a song's lyrics from the page: Spicy Lyrics through its SDK, Deezer
// as a signed-out visitor.
import { DEEZER_QUERY, askOnce, normalizeDeezer } from '../shared/deezer.js'
import { DEFAULTS } from '../shared/settings.js'
import { chooseLyrics, sourcesFor } from '../shared/sources.js'
import { lookup } from '../shared/spicy.js'
import { CLIENT_ID, lrcRedLyrics } from '../shared/translations.js'
import { createGate, sleep } from './gate.js'

// ------------------------------------------------------------ Spicy Lyrics

// Only what the user can fix gets a message.
export const MESSAGES = {
  not_approved: 'This Spicy Lyrics app needs approval.',
  origin_not_allowed: 'This key does not cover the Deezer web origin.',
  wrong_app_type: 'Use an approved Website or Library key.',
  key_refused: 'Check your client key and app status.',
  missing_scope: 'This app needs lyrics access.',
  endpoint_disabled: 'Check access to both search and lyrics.',
  401: 'Spicy Lyrics rejected the key.',
  403: 'Spicy Lyrics denied access. Check app permissions.',
}
// After these a client of the SDK refuses every further call, so the next
// lookup needs a new one.
const FATAL = ['frame_blocked', 'sdk_outdated', 'verification_failed', ...Object.keys(MESSAGES)]
const KEY = 'verse.desktop.publishableKey'
export const validKey = (value) => /^sl_pk_[a-zA-Z0-9_-]{20,80}$/.test(value)
// renderer.cjs defines LIBRARY_KEY around the bundle: '' without one.
export const hasLibraryKey = () => !!LIBRARY_KEY
export const clientKey = () => LIBRARY_KEY || localStorage.getItem(KEY) || ''
export const saveClientKey = (value) => localStorage.setItem(KEY, value)
export const removeClientKey = () => localStorage.removeItem(KEY)

// On Linux the main process can ask with the user's server key, which stays there
// (spicy.cjs). It takes queued songs and hands back what it found.
let serverKey = false
export const hasServerKey = () => serverKey
let known
const serverKnown = globalThis.verseSpicyServer ? new Promise((resolve) => (known = resolve)) : Promise.resolve()
globalThis.verseSpicyKey = (has) => {
  serverKey = has === true
  known?.()
}
let queue = []
let lastId = 0
const waiting = new Map()
globalThis.verseSpicyRequest = () => queue.splice(0)
globalThis.verseSpicyReceive = (id, data) => {
  waiting.get(id)?.(data)
  waiting.delete(id)
}
async function askServer(track, wanted) {
  // Retry also finds a key that was saved since.
  if (!track.fresh) await serverKnown
  if (!globalThis.verseSpicyServer || !(serverKey || track.fresh)) return { unkeyed: true }
  const id = ++lastId
  const { title, artist, isrc, duration, spotify } = track
  const data = await new Promise((resolve) => {
    waiting.set(id, resolve)
    queue.push({ id, title, artist, isrc: String(isrc || ''), duration, spotify, wanted })
    setTimeout(() => globalThis.verseSpicyReceive(id, { failed: true, message: '' }), 100000)
  })
  if (!data.failed) serverKey = !data.unkeyed
  return data
}

// The SDK (developers.spicylyrics.org/docs/sdk) checks once that a person is
// listening, in a frame of its own. The client holds the result, so it is kept.
let activeClient = null
let challenge = { container: null, onChallenge() {} }
const gate = createGate()
function onChallenge(shown) {
  gate.set(shown)
  challenge.onChallenge(shown)
}
/** An answer may take this long, without the time that the box is there. */
const PATIENCE = 45000
/** Longer than the box is ever left alone, as the SDK counts that time. */
const SDK_PATIENCE = 24 * 3600000
/** Where the SDK shows its box when that check needs a click: `container`
 *  returns an element, or null for the corner of the page, and `onChallenge`
 *  is called with whether the box is there. */
export const showChallengesIn = (container, onChallenge) => (challenge = { container, onChallenge })
/** Drop the client and its frame. */
export function dropClient() {
  activeClient?.api.destroy?.()
  activeClient = null
  onChallenge(false)
}

async function askSpicy(track, isCurrent, wanted) {
  const key = clientKey()
  if (activeClient && (activeClient.key !== key || (track.fresh && activeClient.failed))) dropClient()
  if (!validKey(key)) {
    const data = await askServer(track, wanted)
    if (!data.unkeyed) return data
    const message =
      'Add your Spicy Lyrics client key under Lyrics, or import TTML with the arrow above the full lyrics.'
    return { unkeyed: true, message }
  }
  // Songs skipped while the box is there are not looked up after the click.
  await gate.passed()
  if (!isCurrent()) return {}
  try {
    if (!activeClient) {
      const { createClient } = await import('https://cdn.spicylyrics.org/sdk.js')
      if (!isCurrent()) return {}
      activeClient ??= {
        key,
        api: createClient({
          key,
          challengeContainer: challenge.container,
          onChallenge,
          timeoutMs: SDK_PATIENCE,
          // The lyrics are on a dark background in either of Deezer's themes.
          theme: 'dark',
        }),
      }
    }
    const client = activeClient
    client.failed = true
    const ask = (method) => (what) => {
      if (!isCurrent()) throw Object.assign(Error('Song changed'), { code: 'stale' })
      return client.api[method](what)
    }
    const api = { search: ask('search'), getLyrics: ask('getLyrics') }
    const data = await gate.within(lookup(track, api, MESSAGES, wanted), PATIENCE)
    client.failed = !!data.failed
    client.verified ||= !data.failed
    if (client === activeClient && FATAL.includes(String(data.problem))) dropClient()
    return data
  } catch {
    return { failed: true, message: '' }
  }
}

// ------------------------------------------------------------------ Deezer

// The guest token deezer.com gives signed-out visitors, and no cookies, so
// the user's account is not involved. Only the song's ID is sent, and the
// language to translate to.
const DEEZER_GUEST = 'https://auth.deezer.com/login/anonymous?jo=p&rto=c'
const DEEZER_API = 'https://pipe.deezer.com/api'

let guest = { token: '', until: 0 }
async function guestToken(fetcher) {
  if (Date.now() < guest.until) return guest.token
  const options = { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000) }
  const response = await fetcher(DEEZER_GUEST, options)
  const token = response.ok && (await response.json()).jwt
  if (!token) throw Error('no guest token')
  // It lasts six minutes.
  guest = { token, until: Date.now() + 5 * 60000 }
  return token
}

/** Deezer's synced lyrics for a song ID, without rows when it has none, or
 *  null when Deezer could not be asked, twice. */
export async function deezerLyrics(id, fetcher = fetch, pause = 1500) {
  // The user's own uploads have negative IDs, and no lyrics on Deezer.
  if (!/^\d{1,18}$/.test(id)) return normalizeDeezer(null)
  const first = await askDeezer(id, fetcher)
  if (first) return first
  await new Promise((resolve) => setTimeout(resolve, pause))
  return askDeezer(id, fetcher)
}
async function askDeezer(id, fetcher) {
  try {
    const response = await fetcher(DEEZER_API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept-Language': navigator.language,
        Authorization: 'Bearer ' + (await guestToken(fetcher)),
      },
      body: JSON.stringify({ query: DEEZER_QUERY, variables: { id: String(id) } }),
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) throw Error('HTTP ' + response.status)
    const { data } = await response.json()
    return data?.track ? normalizeDeezer(data.track.lyrics) : null
  } catch {
    guest = { token: '', until: 0 }
    return null
  }
}

/** The same, for whoever wants them. */
export const sharedDeezerLyrics = askOnce(deezerLyrics)

// ----------------------------------------------------------------- lrc.red

/** lrc.red's TTML for an ISRC (shared/translations.js), asked for once a minute, as
 *  it may be wanted for the lyrics as well as for their translation. */
const redAnswers = new Map()
export function fetchLrcRed(isrc) {
  if (!redAnswers.has(isrc)) {
    const answer = askLrcRed(isrc)
    const drop = () => redAnswers.get(isrc) === answer && redAnswers.delete(isrc)
    redAnswers.set(isrc, answer)
    answer.then(() => setTimeout(drop, 60000).unref?.(), drop)
  }
  return redAnswers.get(isrc)
}
async function askLrcRed(isrc) {
  // A page cannot set its User-Agent, so lrc.red takes this instead.
  const headers = { 'X-Client-ID': CLIENT_ID }
  const options = { credentials: 'omit', headers, signal: AbortSignal.timeout(12000) }
  const response = await fetch(`https://lrc.red/s/${isrc}.ttml`, options)
  return { status: response.status, text: response.status === 200 ? await response.text() : '' }
}
async function appleLyrics(track) {
  const isrc = String(track.isrc || '').toUpperCase()
  return /^[A-Z0-9]{12}$/.test(isrc) ? lrcRedLyrics(await fetchLrcRed(isrc)) : { rows: [] }
}

// --------------------------------------------------------------------- all

/** The song's ID on Spotify: '' when it is not there, undefined when that can't be told. */
export const findSpotifyId = async (track) => (await askSpicy(track, () => true, [])).spotify

// After others had to stand in for a failing Spicy Lyrics, that is left alone
// until this Date.now(), unless asked by hand (Refetch).
let spicyPaused = 0
/** Deezer's lyrics show when Spicy Lyrics takes longer than this. The first time
 *  it checks who is listening, which can end in the box. */
const EARLY = 4000
const EARLY_FIRST = 10000
/** The lyrics for `track` from the first source in `track.order` (sources.js) that
 *  has them; `early` may get some to show before that. With a Spotify track of the
 *  user's choice (`track.spotify`) only that one's will do. */
export async function fetchLyrics(track, isCurrent = () => true, early = () => {}) {
  if (track.spotify) {
    const data = await askSpicy(track, isCurrent, ['spicy', 'apple'])
    return data.failed && !data.message
      ? { ...data, message: 'Can’t load lyrics right now. Check your connection, then retry.' }
      : data
  }
  const order = track.order || sourcesFor(DEFAULTS)
  const paused = !track.fresh && Date.now() < spicyPaused
  const known = activeClient?.verified || !validKey(clientKey())
  let failed = false
  let asking = null
  const spicy = (wanted) => {
    asking = paused ? Promise.resolve({ failed: true, message: '' }) : askSpicy(track, isCurrent, wanted)
    if (wanted.length) asking.then((answer) => (failed = !!answer.failed))
    return asking
  }
  const deezer = async () => {
    if (order[0] !== 'deezer' && gate.shown()) {
      // Then Spicy Lyrics has the same time again.
      await Promise.race([asking, gate.passed().then(() => sleep(EARLY))])
    }
    return isCurrent() ? sharedDeezerLyrics(String(track.id)) : null
  }
  const data = await chooseLyrics({
    order,
    spicy,
    apple: () => (isCurrent() ? appleLyrics(track) : null),
    deezer,
    early,
    wait: known ? EARLY : EARLY_FIRST,
    // Only for its ID, nobody should have to click the box.
    findId: !!known,
  })
  if (!paused && failed && data.rows?.length) spicyPaused = Date.now() + 60000
  return data
}
