// New releases in Deezer's notifications. Run with Electron and a temporary
// --user-data-dir. Deezer's servers and its store of notifications are
// stand-ins, and minutes last a moment.
const { app, BrowserWindow, session } = require('electron')
const assert = require('node:assert/strict')
const renderer = require('../app/renderer.cjs')

const PAGE = `<!doctype html><meta charset="utf-8">
<div class="page-topbar"><button aria-label="Notifications"></button></div>
<div id="page_player"><div><div><button title="Add to playlist">+</button></div><div></div></div></div>
<script>
  window.dzPlayer = { getCurrentSong: () => ({}), getPosition: () => 1, isPlaying: () => false }
  window.told = []
  const events = { live: { notificationRead: "EVENT.LIVE.notificationRead" }, trigger() {} }
  const user = {
    isLoaded: true,
    data: { NOTIFICATIONS: [{ NOTIFICATION_ID: '55', MEDIA_TYPE: 'album', MEDIA_ID: 7, TITLE: 'Deezer’s', READ: 1 }], TOTAL_NOTIFICATIONS: 1 },
    addNotification(n) {
      user.data.NOTIFICATIONS.unshift({ NOTIFICATION_ID: n.id, MEDIA_TYPE: n.picture.media_type, MEDIA_ID: n.picture.media_id, TITLE: n.title, SUBTITLE: n.subtitle, READ: n.read })
    },
    markNotificationAsRead: function (id) { told.push(id) },
  }
  const parts = {
    a: () => ({ A: user }), b: () => ({ A: events }),
    c: () => ({ z: () => {}, gf: async (signedIn) => (signedIn ? 'mine' : 'loginWithArl') }),
  }
  parts.a.toString = () => 'markNotificationAsRead:function'
  parts.b.toString = () => '"EVENT.LIVE.notificationRead"'
  parts.c.toString = () => 'await c().loginWithArl()'
  const load = (id) => parts[id]()
  load.m = parts
  window.webpackJsonpDeezer = { push: ([, , run]) => run(load) }
  window.user = user
  // It is midnight on the Line Islands, and minutes are short.
  const wait = window.setTimeout
  window.setTimeout = (f, ms, ...args) => wait(f, ms > 900 && ms < 62000 ? 60 : ms, ...args)
  Date.now = () => Date.parse('2026-12-28T10:05:00Z')
</script>`

const lists = { 1: ['10', '11', '14'], 2: ['20'] }
const RECENT = '2026-12-28'
const DATES = { 14: RECENT, 12: RECENT, 13: '2001-01-01', 7: RECENT, 21: RECENT }
const failing = new Set()

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'content-type, authorization',
    },
  })

async function respond(request) {
  const url = new URL(request.url)
  if (url.hostname === 'pipe.deezer.com') {
    if (request.method !== 'POST') return json({})
    // Only the account sees what is out in its country.
    if (request.headers.get('authorization') !== 'Bearer mine') return json({}, 401)
    const { query } = await request.json()
    const asked = [...query.matchAll(/artistId: "(\d+)"/g)].map((match) => match[1])
    const answer = (id) => ({
      albums: { edges: lists[id].map((album) => ({ node: { id: album, releaseDate: DATES[album] || '2015-01-01' } })) },
    })
    return json({ data: Object.fromEntries(asked.map((id) => ['a' + id, answer(id)])) })
  }

  const method = url.searchParams.get('method')
  if (method === 'deezer.getUserData') return json({ error: [], results: { USER: { USER_ID: 1 }, checkForm: 'x' } })
  if (method === 'deezer.pageProfile') {
    return json({ error: [], results: { TAB: { artists: { data: [{ ART_ID: '1' }, { ART_ID: '2' }] } } } })
  }
  if (method === 'album.getData') {
    const { alb_id: id } = await request.json()
    if (failing.has(id)) return json({}, 500)
    const album = { ALB_ID: id, ALB_TITLE: 'Album ' + id, ART_NAME: 'Someone', ALB_PICTURE: 'a' }
    return json({ error: [], results: { ...album, DIGITAL_RELEASE_DATE: DATES[id] } })
  }
  if (url.pathname !== '/') return json({})
  return new Response(PAGE, { headers: { 'Content-Type': 'text/html' } })
}

/** Runs in the page: click a module's switch in Verse settings. */
function clickSwitch(id) {
  const root = document.querySelector('#verse-root').shadowRoot
  root.querySelector('[title="Verse settings"]')?.click()
  document.querySelector('[title="Verse settings"]')?.click()
  const tabs = [...root.querySelectorAll('#prefs nav button')]
  tabs.find((tab) => tab.textContent === 'Tweaks').click()
  root.querySelector(`input[data-module=${id}]`).click()
  root.querySelector('#prefs').close()
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function main() {
  const isolated = session.fromPartition('verse-new-releases-test')
  isolated.protocol.handle('https', respond)
  const window = new BrowserWindow({
    show: false,
    webPreferences: { session: isolated, contextIsolation: true, backgroundThrottling: false },
  })
  const run = (code) => window.webContents.executeJavaScript(code)
  const until = async (condition) => {
    for (let i = 0; i < 200 && !(await run(condition)); i++) await sleep(50)
  }
  const load = async () => {
    await window.webContents.loadURL('https://www.deezer.com/')
    await run(renderer())
    await until(`JSON.parse(localStorage.getItem('verse.newReleases'))?.seen[2]`)
  }
  const shown = () => run('user.data.NOTIFICATIONS.map((n) => n.TITLE + (n.READ ? "" : " (new)"))')
  const step = (name, actual, expected) => {
    assert.deepEqual(actual, expected, name)
    console.log('ok', name)
  }

  // As version 1 left it, which had missed that one.
  await window.webContents.loadURL('https://www.deezer.com/')
  await run(`localStorage.setItem('verse.newReleases', '{"user":"1","seen":{"1":["14","10","11"]},"found":[]}')`)
  await load()
  step('the first look finds what came out today', await shown(), ['Album 14 (new)', 'Deezer’s'])

  // 13 is old, Deezer has told about 7 itself, and 21 can't be looked up yet.
  failing.add('21')
  lists[1] = ['12', '13', '7', '10', '11', '14']
  lists[2] = ['20', '21']
  await until('user.data.NOTIFICATIONS.length === 3')
  await sleep(300)
  step('what came out is added once', await shown(), ['Album 12 (new)', 'Album 14 (new)', 'Deezer’s'])

  failing.clear()
  await until('user.data.NOTIFICATIONS.length === 4')
  step('one that failed comes later', await shown(), ['Album 21 (new)', 'Album 12 (new)', 'Album 14 (new)', 'Deezer’s'])

  await run('user.markNotificationAsRead("verse-12"); user.markNotificationAsRead("55")')
  step('reading ours is not told to Deezer', await run('told'), ['55'])

  await load()
  step('they are back after a restart', await shown(), ['Album 21 (new)', 'Album 12', 'Album 14 (new)', 'Deezer’s'])
  step('the total counts them', await run('user.data.TOTAL_NOTIFICATIONS'), 4)

  await run(`(${clickSwitch})('bell')`)
  step('off: only Deezer’s', await shown(), ['Deezer’s'])
}

app
  .whenReady()
  .then(main)
  .then(() => app.exit(0))
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
