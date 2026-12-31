// Spicy Lyrics with the user's own server key (Linux with KWallet), for keys
// that must not get into the page. The page queues a song; the key is read from
// the wallet (wallet.py) and used here only. "Verse Key Setup" of the original
// Linux mod saves it. The lookup itself is shared/spicy.js, built by build.mjs.
const path = require('node:path')
const { execFile } = require('node:child_process')
const { lookup } = require('../dist/spicy.cjs')

const API = 'https://api.spicylyrics.org/v1/'
const MESSAGES = {
  401: 'Spicy Lyrics rejected the key.',
  403: 'Spicy Lyrics denied access. Check app permissions.',
}

/** The key, or ''. The wallet may ask to be unlocked first. */
function keyring() {
  if (process.platform !== 'linux') return Promise.resolve('')
  return new Promise((resolve) => {
    execFile('/usr/bin/python3', [path.join(__dirname, 'wallet.py')], { timeout: 95000 }, (error, stdout) => {
      const key = error ? '' : stdout.trim()
      resolve(/^sl_sk_[\x21-\x7e]+$/.test(key) ? key : '')
    })
  })
}

/** What the page asked for, or null. */
function clean(query) {
  const text = (value) => (typeof value === 'string' ? value.slice(0, 300) : '')
  const track = {
    title: text(query?.title),
    artist: text(query?.artist),
    isrc: text(query?.isrc),
    duration: Number(query?.duration) || 0,
  }
  if (/^[a-zA-Z0-9]{22}$/.test(text(query?.spotify))) track.spotify = query.spotify
  if (Array.isArray(query?.wanted)) track.wanted = query.wanted.filter((kind) => kind === 'spicy' || kind === 'apple')
  return track.title && track.artist && Number.isSafeInteger(query.id) ? track : null
}

async function lyrics(track, fetcher = fetch, read = keyring) {
  const key = await read()
  if (!key) return { unkeyed: true, message: '' }
  async function api(where) {
    const response = await fetcher(API + where, {
      headers: { Authorization: 'Bearer ' + key },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) throw Object.assign(Error(), { status: response.status })
    return (await response.json()).Body
  }
  const client = {
    search: (params) => api('tracks/search?' + new URLSearchParams(params)),
    getLyrics: (id) => api('lyrics/' + encodeURIComponent(id)),
  }
  return lookup(track, client, MESSAGES, track.wanted)
}

/** Answer the page until it goes away. `run` runs a script on deezer.com only. */
function attach(contents, run, read = keyring) {
  read()
    .then((key) => run(`window.verseSpicyKey?.(${!!key})`))
    .catch(() => {})
  let busy = false
  const timer = setInterval(async () => {
    if (busy || contents.isDestroyed()) return
    busy = true
    try {
      const queries = await run('window.verseSpicyRequest?.()')
      for (const query of Array.isArray(queries) ? queries.slice(-3) : []) {
        const track = clean(query)
        if (!track) continue
        lyrics(track, fetch, read)
          .then((data) => run(`window.verseSpicyReceive?.(${query.id},${JSON.stringify(data)})`))
          .catch(() => {})
      }
    } catch {
    } finally {
      busy = false
    }
  }, 300)
  return () => clearInterval(timer)
}

module.exports = { attach, clean, lyrics }
