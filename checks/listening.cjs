// Run with Electron and a temporary --user-data-dir. No live Deezer profile.
// Add a file name to save a picture of the page there.
const { app, BrowserWindow, session } = require('electron')
const { writeFileSync } = require('node:fs')
const renderer = require('../app/renderer.cjs')

const URL_DEEZER = 'https://www.deezer.com/'
const URL_PROFILE = URL_DEEZER + 'us/profile/7'
const picture = process.argv.find((arg) => arg.endsWith('.png'))

const PAGE = `<!doctype html><body style="background:#121216;color:#fff;font-family:sans-serif">
<div class="page-topbar"><button aria-label="Notifications"></button><div data-testid="topbar-profile"></div></div>
<main id="page_content"><div id="page_profile"><div style="width:280px"><div data-testid="user-cover" style="height:280px;border-radius:50%;background:#a7a"></div></div><div><div class="profile-header-info"><h1>Tester</h1></div></div><div id="actions"></div></div></main>
<div id="page_player"></div>`

const ACCOUNT = {
  USER: {
    USER_ID: 7,
    INSCRIPTION_DATE: '2019-04-07',
    RECOMMENDATION_COUNTRY: 'FR',
    OPTIONS: { license_country: 'FR' },
  },
  OFFER_NAME: 'Deezer Premium',
  checkForm: 'x',
}

/** Runs in the page before Verse: what an earlier session saved. */
function prepare() {
  const day = (ago) => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago, 12).toLocaleDateString('sv')
  }
  const days = { [day(0)]: [2, 600], [day(10)]: [10, 1800], [day(100)]: [100, 18000] }
  const stats = { since: Date.now() - 200 * 86400000, plays: 1112, seconds: 200400, until: Date.now(), open: [], days }
  if (!localStorage.getItem('verse.listening.7')) localStorage.setItem('verse.listening.7', JSON.stringify(stats))
  window.dzPlayer = { getCurrentSong: () => ({}), getPosition: () => 0, isPlaying: () => false }
}

/** Runs in the page. */
async function exercise(reloaded) {
  async function wait(label, condition) {
    for (let i = 0; i < 60; i++) {
      if (condition()) return
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    throw Error('Failed: ' + label + ', ' + document.querySelector('#page_profile').innerText)
  }
  const box = () => document.querySelector('.verse-listening')
  const shows = (...values) =>
    [...(box()?.querySelectorAll('dd') || [])].map((dd) => dd.firstChild.data).join() === values.join()
  // Long before the history is asked for.
  if (reloaded) return wait('the saved choice after a restart', () => shows('12', '40'))
  await wait('saved totals', () => shows('1,112', '3,340'))
  const root = document.querySelector('#verse-root').shadowRoot
  document.querySelector('.page-topbar button[aria-label="Verse settings"]').click()
  const tab = () => [...root.querySelectorAll('#prefs nav button')].find((each) => each.textContent === 'Tweaks')
  await wait('the Tweaks page', tab)
  tab().click()
  const toggle = (id) => root.querySelector(`input[data-module="${id}"]`)
  const picker = () => root.querySelector('#fields [data-setting="listening"] select')
  const choose = (range) => {
    picker().value = range
    picker().dispatchEvent(new Event('input'))
  }
  const rows = new Set([...document.querySelectorAll('.verse-facts dt')].map((dt) => dt.getBoundingClientRect().top))
  if (rows.size !== 2) throw Error('Not two rows but ' + rows.size)
  choose('Today')
  await wait('today', () => shows('2', '10'))
  choose('Last year')
  await wait('last year', () => shows('112', '340'))
  choose('Last 2 weeks')
  await wait('two weeks', () => shows('12', '40'))

  // The share button, on one's own profile and beside Follow on another's.
  const share = () => document.querySelector('#actions > .verse-share')
  const own = () => document.querySelector('.verse-share:has(+ .verse-picture)')
  await wait('the share button on the picture', () => own() && !share())
  const [left, right] = [own(), own().nextElementSibling].map((each) => each.getBoundingClientRect())
  const cover = document.querySelector('[data-testid=user-cover]').getBoundingClientRect()
  if (left.top !== right.top || left.height !== right.height) throw Error('The buttons on the picture are not level')
  if (Math.abs(left.left - cover.left - (cover.right - right.right)) > 1)
    throw Error('They are not as far from the sides')
  let copied = ''
  navigator.clipboard.writeText = async (text) => void (copied = text)
  own().click()
  await wait('the link of this profile', () => copied === 'https://www.deezer.com/profile/7')
  history.pushState(null, '', '/us/profile/8')
  document.querySelector('#actions').innerHTML = '<button>Follow</button>'
  await wait('it is after Follow, on another profile', () => share()?.previousElementSibling?.textContent === 'Follow')
  share().click()
  await wait('the link of the other profile', () => copied === 'https://www.deezer.com/profile/8')
  history.pushState(null, '', '/us/profile/7')
  document.querySelector('#actions').textContent = ''
  await wait('it is on the picture again', () => own() && !share())

  toggle('profile').click()
  await wait('no share button without profile extras', () => !document.querySelector('.verse-share'))
  await wait('listening time without profile extras', () => box() && !document.querySelector('.verse-account'))
  toggle('profile').click()
  await wait('profile extras above it again', () => box().previousElementSibling?.matches('.verse-account'))
  toggle('listening').click()
  await wait('profile extras without listening time', () => !box() && document.querySelector('.verse-account'))
  if (picker()) throw Error('The choice of time is there without listening time')
  toggle('listening').click()
  await wait('listening time again', () => shows('12', '40'))
}

function respond(request) {
  const url = new URL(request.url)
  if (request.url === URL_PROFILE) return new Response(PAGE, { headers: { 'Content-Type': 'text/html' } })
  if (url.searchParams.get('method') === 'deezer.getUserData') return Response.json({ error: [], results: ACCOUNT })
  return new Response('{}', { status: 404 })
}

async function main() {
  const isolated = session.fromPartition('verse-listening-test')
  isolated.protocol.handle('https', respond)
  const win = new BrowserWindow({
    show: !!picture,
    width: 1280,
    height: 800,
    webPreferences: { session: isolated, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  })
  for (const reloaded of [false, true]) {
    await win.loadURL(URL_PROFILE)
    await win.webContents.executeJavaScript(`(${prepare})()`)
    await win.webContents.executeJavaScript(renderer())
    await win.webContents.executeJavaScript(`(${exercise})(${reloaded})`)
  }
  if (picture) writeFileSync(picture, (await win.webContents.capturePage()).toPNG())
  console.log('Listening time: saved totals, ranges in the settings and its own switch passed')
}

app
  .whenReady()
  .then(main)
  .then(() => app.exit(0))
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
