// Sends plays to Last.fm and scrobble.now, which speaks Last.fm's API as well. The page
// says what is heard (src/broadcast.js). Sign-ins stay here: nothing of them gets there.
const { createHash, randomBytes } = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

const SERVICES = {
  lastfm: { name: 'Last.fm', api: 'https://ws.audioscrobbler.com/2.0/', auth: 'https://www.last.fm/api/auth/' },
  // Takes any key, so this one only says who asks.
  scrobblenow: {
    name: 'scrobble.now',
    api: 'https://scrobble.now/2.0/',
    auth: 'https://scrobble.now/api/auth/',
    key: createHash('md5').update('Verse for Deezer').digest('hex'),
    secret: 'verse',
    asks: true,
  },
}
const BATCH = 50
const MOST = 2000
/** Last.fm takes no older plays. */
const OLDEST = 14 * 86400000
const RETRY = 60000
const MOST_RETRY = 30 * 60000
/** How long a sign-in in the browser may take. */
const PATIENCE = 10 * 60000
const ASK_EVERY = 3000
/** Errors after which the same request may work later: offline, busy or too many. */
const LATER = [8, 11, 16, 29]
const SIGNED_OUT = [4, 9, 14, 17]
const UNAUTHORIZED = 14

/** Last.fm's signature: all parameters by name, then the secret, as MD5. */
function sign(params, secret) {
  const text = Object.keys(params)
    .sort()
    .map((name) => name + params[name])
    .join('')
  return createHash('md5')
    .update(text + secret, 'utf8')
    .digest('hex')
}

/** A song's parameters, numbered in a batch. */
function songParams({ title, artist, album, duration }, end = '') {
  return {
    ['artist' + end]: artist,
    ['track' + end]: title,
    ...(album && { ['album' + end]: album }),
    ...(duration > 0 && { ['duration' + end]: String(Math.round(duration)) }),
  }
}

/** `keys` has { key, secret } by service, `file` keeps sign-ins and plays not sent yet,
 *  `open` opens a page in the browser and `changed` runs when `state()` has news. */
function createScrobbler({ file, keys = {}, open, changed = () => {}, fetcher = fetch, now = Date.now }) {
  const services = Object.fromEntries(
    Object.entries(SERVICES).map(([id, service]) => [id, { ...service, ...(keys[id]?.secret && keys[id]) }]),
  )
  /** By service: { name, session, waiting: [{ title, artist, album, duration, at }] }. */
  let accounts = {}
  try {
    accounts = JSON.parse(fs.readFileSync(file, 'utf8')).accounts || {}
  } catch {}
  /** What is going on, by service: { problem, connecting, sending, retry, timer }. */
  const work = Object.fromEntries(Object.keys(services).map((id) => [id, { retry: RETRY }]))

  function save() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const temp = file + '.tmp'
      // Whoever has a session can add plays, so it is only for this user.
      fs.writeFileSync(temp, JSON.stringify({ accounts }), { mode: 0o600 })
      fs.renameSync(temp, file)
    } catch {
      console.warn('Verse could not save the scrobbling accounts.')
    }
  }

  async function ask(id, method, params, post = false) {
    const { api, key, secret } = services[id]
    const signed = { ...params, method, api_key: key }
    const all = new URLSearchParams({ ...signed, api_sig: sign(signed, secret), format: 'json' })
    const options = { headers: { 'User-Agent': 'Verse' }, redirect: 'error', signal: AbortSignal.timeout(15000) }
    const response = post
      ? await fetcher(api, { ...options, method: 'POST', body: all })
      : await fetcher(api + '?' + all, options)
    const data = await response.json().catch(() => null)
    if (data?.error) throw Object.assign(Error(String(data.message).slice(0, 200)), { code: Number(data.error) })
    if (!response.ok || !data) throw Error('HTTP ' + response.status)
    return data
  }

  // --------------------------------------------------------------- signing in

  async function connect(id) {
    const { key, asks, auth } = services[id]
    if (!key) return
    const before = accounts[id]
    disconnect(id)
    const attempt = (work[id].connecting = { end() {} })
    work[id].problem = ''
    changed()
    const waits = () => work[id].connecting === attempt
    const until = now() + PATIENCE
    try {
      const session = asks ? await askForSession() : await waitForBrowser()
      if (!waits() || !session) return
      const name = String(session.name).slice(0, 80)
      // What was played while signed out, if this is still the same account.
      const waiting = before?.name === name ? before.waiting : []
      accounts[id] = { name, session: String(session.key), waiting }
      save()
      send(id)
    } catch {
      if (waits()) work[id].problem = 'Could not connect. Try again.'
    } finally {
      attempt.end()
      if (waits()) work[id].connecting = null
      changed()
    }

    /** Asks until the user has allowed it in the browser. */
    async function askForSession() {
      const { token } = await ask(id, 'auth.getToken', {})
      open(auth + '?' + new URLSearchParams({ api_key: key, token }))
      while (waits() && now() < until) {
        await new Promise((resolve) => setTimeout(resolve, ASK_EVERY))
        if (!waits()) return
        try {
          return (await ask(id, 'auth.getSession', { token })).session
        } catch (error) {
          if (error.code !== UNAUTHORIZED) throw error
        }
      }
    }

    /** The browser comes back with a token, to an address only this knows. */
    async function waitForBrowser() {
      const place = '/' + randomBytes(16).toString('hex')
      let timer
      const token = await new Promise((resolve, reject) => {
        const server = http.createServer((request, response) => {
          const { pathname, searchParams } = new URL(request.url, 'http://127.0.0.1')
          const given = searchParams.get('token')
          response.setHeader('Content-Type', 'text/html; charset=utf-8')
          response.setHeader('Connection', 'close')
          if (pathname !== place || !given) return response.writeHead(404).end()
          response.end('<title>Verse</title><p>Done. You can close this page and go back to Deezer.')
          resolve(given)
        })
        attempt.end = () => {
          clearTimeout(timer)
          server.close()
          resolve('')
        }
        timer = setTimeout(() => resolve(''), PATIENCE)
        server.on('error', reject)
        server.listen(0, '127.0.0.1', () => {
          const cb = `http://127.0.0.1:${server.address().port}${place}`
          open(auth + '?' + new URLSearchParams({ api_key: key, cb }))
        })
      })
      return token && (await ask(id, 'auth.getSession', { token })).session
    }
  }

  function disconnect(id) {
    const { connecting, timer } = work[id]
    work[id].connecting = null
    connecting?.end()
    clearTimeout(timer)
    Object.assign(work[id], { timer: null, retry: RETRY, problem: '' })
    if (accounts[id]) {
      delete accounts[id]
      save()
    }
    changed()
  }

  // ----------------------------------------------------------------- sending

  /** The service does not know the session any more. Plays wait for the next one. */
  function signedOut(id) {
    accounts[id].session = ''
    save()
    work[id].problem = 'Signed out. Connect again.'
    changed()
  }

  async function send(id) {
    const account = accounts[id]
    const own = work[id]
    if (own.sending || own.timer || !account?.session) return
    account.waiting = account.waiting.filter(({ at }) => now() - at < OLDEST).slice(-MOST)
    const batch = account.waiting.slice(0, BATCH)
    if (!batch.length) return
    own.sending = true
    let again = false
    try {
      const params = { sk: account.session }
      batch.forEach((play, i) => {
        Object.assign(params, songParams(play, `[${i}]`), { [`timestamp[${i}]`]: String(Math.floor(play.at / 1000)) })
      })
      await ask(id, 'track.scrobble', params, true)
      again = true
      own.retry = RETRY
    } catch ({ code }) {
      if (accounts[id] === account) {
        if (SIGNED_OUT.includes(code)) signedOut(id)
        else if (code && !LATER.includes(code)) again = true
        else {
          own.timer = setTimeout(() => {
            own.timer = null
            send(id)
          }, own.retry)
          own.timer.unref?.()
          own.retry = Math.min(own.retry * 2, MOST_RETRY)
        }
      }
    }
    own.sending = false
    if (again) {
      // Taken, or refused for good.
      account.waiting = account.waiting.filter((play) => !batch.includes(play))
      if (accounts[id] === account) save()
    }
    changed()
    if (again || accounts[id] !== account) return send(id)
  }

  const usable = (song) =>
    typeof song?.title === 'string' && song.title && typeof song.artist === 'string' && song.artist
  const clean = ({ title, artist, album, duration }) => ({
    title: title.slice(0, 500),
    artist: artist.slice(0, 500),
    album: typeof album === 'string' ? album.slice(0, 500) : '',
    duration: Number(duration) || 0,
  })

  return {
    services,
    connect,
    disconnect,
    /** This song has started. Only for the moment, so not tried again. */
    async playing(song) {
      if (!usable(song)) return
      await Promise.all(
        Object.entries(accounts).map(async ([id, { session }]) => {
          if (!session) return
          try {
            await ask(id, 'track.updateNowPlaying', { ...songParams(clean(song)), sk: session }, true)
          } catch ({ code }) {
            if (SIGNED_OUT.includes(code) && accounts[id]?.session === session) signedOut(id)
          }
        }),
      )
    },
    /** This song, started `at`, counts as played. */
    async played(song, at) {
      if (!usable(song) || !Number.isFinite(at)) return
      const ids = Object.keys(accounts)
      for (const id of ids) accounts[id].waiting.push({ ...clean(song), at })
      if (ids.length) save()
      await Promise.all(ids.map(send))
    },
    /** Send what an earlier session could not. */
    flush: () => Promise.all(Object.keys(accounts).map(send)),
    /** For the settings: { name, account, waiting, connecting, problem, available } each. */
    state: () =>
      Object.entries(services).map(([id, { name, key }]) => ({
        id,
        name,
        available: !!key,
        account: accounts[id]?.session ? accounts[id].name : '',
        waiting: accounts[id]?.waiting.length || 0,
        connecting: !!work[id].connecting,
        problem: work[id].problem || '',
      })),
  }
}

module.exports = { createScrobbler, sign }
