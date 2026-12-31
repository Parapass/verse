import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import keys from '../app/keys.cjs'
import { createScrobbler, sign } from '../app/scrobble.cjs'

const KEYS = { lastfm: { key: 'a'.repeat(32), secret: 'b'.repeat(32) } }
const song = { title: 'Déjà Vu', artist: 'Artist', album: 'Album', duration: 200 }
const DAY = 86400000

/** A scrobbler with a pretended service: `answer(method, params, host)` replies. */
function setup(t, answer, more = {}) {
  const folder = more.folder || fs.mkdtempSync(path.join(os.tmpdir(), 'verse scrobble '))
  if (!more.folder) t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const file = path.join(folder, 'scrobbling.json')
  const asked = []
  const opened = []
  const fetcher = async (url, { method = 'GET', body } = {}) => {
    const address = new URL(url)
    const params = Object.fromEntries(body || address.searchParams)
    asked.push({ ...params, http: method, host: address.host })
    const reply = await answer(params.method, params, address.host)
    if (reply instanceof Error) throw reply
    return Response.json(reply, { status: reply.error ? 400 : 200 })
  }
  const options = { file, keys: KEYS, open: (url) => (opened.push(url), more.browser?.(url)), fetcher, now: more.now }
  return { folder, file, asked, opened, scrobbler: createScrobbler(options) }
}
const account = (waiting = []) => ({ accounts: { lastfm: { name: 'me', session: 'S', waiting } } })
const signedIn = (t, answer, waiting, now) => {
  const first = setup(t, answer)
  fs.writeFileSync(first.file, JSON.stringify(account(waiting)))
  return setup(t, answer, { folder: first.folder, now })
}
const saved = ({ file }) => JSON.parse(fs.readFileSync(file, 'utf8')).accounts.lastfm

test('scrobbling: the signature is the one Last.fm describes', () => {
  // md5('api_keyxxxxxxxxxxmethodauth.getSessiontokenyyyyyymysecret')
  const params = { token: 'yyyyyy', method: 'auth.getSession', api_key: 'xxxxxxxxxx' }
  assert.equal(sign(params, 'mysecret'), '61c45a02d5f7b9a11e7db6ec6b01e1d3')
})

test('scrobbling: signing in to Last.fm comes back from the browser, once and to one address', async (t) => {
  const { scrobbler, asked, opened, file } = setup(
    t,
    (method, { token }) => (assert.equal(token, 'T'), { session: { name: 'me', key: 'S' } }),
    {
      async browser(url) {
        const back = new URL(new URL(url).searchParams.get('cb'))
        assert.equal(back.hostname, '127.0.0.1')
        assert.equal((await fetch(new URL('/other?token=X', back))).status, 404)
        assert.equal((await fetch(back + '?token=T')).status, 200)
      },
    },
  )
  await scrobbler.connect('lastfm')
  assert.ok(opened[0].startsWith('https://www.last.fm/api/auth/?api_key=' + KEYS.lastfm.key))
  assert.deepEqual(
    asked.map(({ method, host }) => [method, host]),
    [['auth.getSession', 'ws.audioscrobbler.com']],
  )
  assert.equal(scrobbler.state()[0].account, 'me')
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600)
  assert.ok(!JSON.stringify(scrobbler.state()).includes('"S"'), 'the page does not get the session')
  scrobbler.disconnect('lastfm')
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).accounts, {})
})

test('scrobbling: signing in to scrobble.now waits until it was allowed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let tries = 0
  const { scrobbler, opened } = setup(t, (method) => {
    if (method === 'auth.getToken') return { token: 'T' }
    return ++tries < 3 ? { error: 14, message: 'Not yet' } : { session: { name: 'you', key: 'S' } }
  })
  const connecting = scrobbler.connect('scrobblenow')
  while (tries < 3) {
    await new Promise(setImmediate)
    t.mock.timers.tick(3000)
  }
  await connecting
  assert.match(opened[0], /^https:\/\/scrobble\.now\/api\/auth\/\?api_key=Deezer-Verse&token=T$/)
  assert.equal(scrobbler.state()[1].account, 'you')
})

test('scrobbling: a sign-in can be cancelled', async (t) => {
  const { scrobbler } = setup(t, () => assert.fail())
  const connecting = scrobbler.connect('lastfm')
  assert.equal(scrobbler.state()[0].connecting, true)
  await new Promise((resolve) => setTimeout(resolve, 50))
  scrobbler.disconnect('lastfm')
  await connecting
  assert.deepEqual([scrobbler.state()[0].connecting, scrobbler.state()[0].account], [false, ''])
})

test('scrobbling: now playing, then the play with when it started', async (t) => {
  const { scrobbler, asked } = signedIn(t, () => ({}))
  await scrobbler.playing(song)
  await scrobbler.played(song, Date.now() - 5000)
  const [now, play] = asked
  assert.deepEqual(
    [now.method, now.http, now.track, now.duration],
    ['track.updateNowPlaying', 'POST', 'Déjà Vu', '200'],
  )
  assert.deepEqual(
    [play.method, play['artist[0]'], play['album[0]'], play.sk],
    ['track.scrobble', 'Artist', 'Album', 'S'],
  )
  assert.ok(Math.abs(play['timestamp[0]'] - Date.now() / 1000 + 5) < 2)
  const { api_sig, format, http, host, ...signed } = play
  assert.equal(api_sig, sign(signed, KEYS.lastfm.secret))
  assert.equal(scrobbler.state()[0].waiting, 0)
  await scrobbler.played({ title: 'No artist' }, Date.now())
  assert.equal(asked.length, 2)
})

test('scrobbling: plays wait while offline, also until the next start, but not for ever', async (t) => {
  let online = false
  const answer = () => (online ? {} : Error('offline'))
  const now = Date.now()
  const old = { ...song, at: now - 15 * DAY }
  const first = signedIn(t, answer, [old])
  await first.scrobbler.played(song, now)
  await first.scrobbler.played({ ...song, title: 'Two' }, now + 1000)
  assert.equal(first.scrobbler.state()[0].waiting, 2)
  assert.equal(first.asked.length, 1, 'not again right away')

  online = true
  const next = setup(t, answer, { folder: first.folder })
  await next.scrobbler.flush()
  assert.deepEqual([next.asked[0]['track[0]'], next.asked[0]['track[1]']], ['Déjà Vu', 'Two'])
  assert.equal(saved(next).waiting.length, 0)
})

test('scrobbling: fifty at a time', async (t) => {
  const plays = Array.from({ length: 70 }, (_, i) => ({ ...song, at: Date.now() - i * 1000 }))
  const { scrobbler, asked } = signedIn(t, () => ({}), plays)
  await scrobbler.flush()
  assert.deepEqual(
    asked.map((each) => Object.keys(each).filter((name) => name.startsWith('track[')).length),
    [50, 20],
  )
})

test('scrobbling: when access was taken away it says so, and keeps the plays', async (t) => {
  const { scrobbler, ...rest } = signedIn(t, () => ({ error: 9, message: 'Invalid session key' }))
  await scrobbler.played(song, Date.now())
  const [state] = scrobbler.state()
  assert.deepEqual([state.account, state.waiting], ['', 1])
  assert.match(state.problem, /Connect again/)
  assert.equal(saved(rest).session, '')
})

test('scrobbling: a play that is refused for good is not sent for ever', async (t) => {
  const { scrobbler, asked } = signedIn(t, () => ({ error: 6, message: 'Invalid parameters' }))
  await scrobbler.played(song, Date.now())
  assert.deepEqual([asked.length, scrobbler.state()[0].waiting], [1, 0])
})

test('the keys of Last.fm and Discord: the user’s own first, and only what looks like one', (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'verse keys '))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const file = (name, data) => {
    fs.writeFileSync(path.join(folder, name), JSON.stringify(data))
    return path.join(folder, name)
  }
  const built = file('built', { key: '', lastfm: KEYS.lastfm, discord: '1'.repeat(18) })
  assert.deepEqual(keys([path.join(folder, 'none'), built]), { lastfm: KEYS.lastfm, discord: '1'.repeat(18) })
  const own = file('own', { lastfm: { key: 'short' }, discord: '2'.repeat(19) })
  assert.deepEqual(keys([own, built]), { lastfm: KEYS.lastfm, discord: '2'.repeat(19) })
  assert.deepEqual(keys([own, own]).lastfm, null)
})
