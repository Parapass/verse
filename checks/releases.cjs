// The album lists of artist pages. Run with Electron and a temporary
// --user-data-dir. The page only asks for lists, as Deezer's does, and both of
// Deezer's servers are stand-ins.
const { app, BrowserWindow, session } = require('electron')
const assert = require('node:assert/strict')
const renderer = require('../app/renderer.cjs')

const PAGE = `<!doctype html>
<div id="page_player">
  <div>
    <div><button title="Add to playlist">+</button></div>
    <div></div>
  </div>
</div>
<script>
  window.dzPlayer = {
    getCurrentSong: () => ({}),
    getPosition: () => 1,
    isPlaying: () => false,
  }
</script>`

// [id, title, the date Deezer shows, the date it came out], as Deezer sorts them.
const ALBUMS = [
  ['5', 'Newest', '2023-01-01', '2023-01-01'],
  ['4', 'Between', '2021-06-01', '2021-06-01'],
  ['3', 'First', '2020-01-01', '2020-01-01'],
  ['2', 'First (Deluxe)', '2020-01-01', '2022-01-01'],
  ['1', 'Oldest', '2010-01-01', '2018-01-01'],
]

const lookedUp = []
let broken = false

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': 'https://www.deezer.com',
      'Access-Control-Allow-Headers': 'content-type',
    },
  })

/** Deezer's list: `nb` albums after `cursor`. */
function list({ nb, cursor }) {
  if (nb > 110) return { errors: [{ message: 'The query exceeds the maximum complexity' }] }

  const start = cursor ? ALBUMS.findIndex(([id]) => id === cursor) + 1 : 0
  const part = ALBUMS.slice(start, start + nb)
  const edges = part.map(([id, displayTitle, date]) => ({
    cursor: id,
    node: { id, displayTitle, releaseDate: date + 'T00:00:00.000Z' },
  }))
  const pageInfo = { hasNextPage: start + nb < ALBUMS.length, endCursor: part.at(-1)?.[0] ?? null }
  // Deezer reports single fields it won't give, next to the albums.
  const errors = [{ message: 'Unlogged token does not allow access to this field' }]
  return { errors, data: { artist: { id: '9', albums: { edges, pageInfo } } } }
}

async function respond(request) {
  const url = new URL(request.url)

  if (url.hostname === 'pipe.deezer.com') {
    if (request.method !== 'POST') return json({})
    const { operationName, variables } = await request.json()
    if (operationName !== 'AlbumFull') return json(list(variables))
    const [id, , date] = ALBUMS.find((album) => album[0] === variables.albumId)
    return json({ data: { album: { id, releaseDate: date + 'T00:00:00.000Z' } } })
  }

  const method = url.searchParams.get('method')
  if (method === 'deezer.getUserData') {
    return json({ error: [], results: { USER: { USER_ID: 1 }, checkForm: 'x' } })
  }
  if (method === 'album.getData') {
    const { alb_id: id } = await request.json()
    lookedUp.push(id)
    if (broken) return json({}, 500)

    const [, , , date] = ALBUMS.find((album) => album[0] === id)
    const dates = { PHYSICAL_RELEASE_DATE: date, DIGITAL_RELEASE_DATE: date }
    return json({ error: [], results: { ALB_ID: id, ...dates } })
  }

  if (url.pathname !== '/') return json({})
  return new Response(PAGE, { headers: { 'Content-Type': 'text/html' } })
}

/** Runs in the page: ask for a whole list in parts, and give the parts. */
async function readList(nb, order, role = 'MAIN') {
  const parts = []
  let cursor = null
  do {
    const variables = { artistId: '9', nb, order, cursor, roles: [role] }
    const body = JSON.stringify({ operationName: 'ArtistDiscographyByType', variables })
    const response = await fetch('https://pipe.deezer.com/api', { method: 'POST', body })
    const { edges, pageInfo } = (await response.json()).data.artist.albums

    parts.push(edges.map(({ node }) => `${node.displayTitle} ${node.releaseDate.slice(0, 4)}`))
    cursor = pageInfo.hasNextPage ? pageInfo.endCursor : null
  } while (cursor)
  return parts
}

/** Runs in the page: the date on an album page. */
async function readAlbum(albumId) {
  const body = JSON.stringify({ operationName: 'AlbumFull', variables: { albumId } })
  const response = await fetch('https://pipe.deezer.com/api', { method: 'POST', body })
  return (await response.json()).data.album.releaseDate
}

/** Runs in the page: click a module's switch in Verse settings. */
function clickSwitch(id) {
  const root = document.querySelector('#verse-root').shadowRoot
  root.querySelector('[title="Verse settings"]').click()

  const tabs = [...root.querySelectorAll('#prefs nav button')]
  tabs.find((tab) => tab.textContent === 'Modules').click()

  root.querySelector(`input[data-module=${id}]`).click()
  root.querySelector('#prefs').close()
}

function step(name, actual, expected) {
  assert.deepEqual(actual, expected, name)
  console.log('ok', name)
}

async function main() {
  const isolated = session.fromPartition('verse-releases-test')
  isolated.protocol.handle('https', respond)

  const window = new BrowserWindow({
    show: false,
    webPreferences: { session: isolated, contextIsolation: true, backgroundThrottling: false },
  })
  const run = (code) => window.webContents.executeJavaScript(code)
  const call = (fn, ...args) => run(`(${fn})(...${JSON.stringify(args)})`)
  const load = async () => {
    await window.webContents.loadURL('https://www.deezer.com/')
    await run(renderer())
  }

  const byDeezer = ['Newest 2023', 'Between 2021', 'First 2020', 'First (Deluxe) 2020', 'Oldest 2010']
  const byVerse = ['Newest 2023', 'First (Deluxe) 2022', 'Between 2021', 'First 2020', 'Oldest 2010']

  await load()
  broken = true
  step('no dates: as Deezer has it', await call(readList, 30, 'RELEASE_DATE'), [byDeezer])

  broken = false
  lookedUp.length = 0
  step('the deluxe is where it belongs', await call(readList, 30, 'RELEASE_DATE'), [byVerse])
  step('only versions of one album are looked up', lookedUp.sort(), ['2', '3'])
  step('in parts, too', await call(readList, 2, 'RELEASE_DATE'), [
    byVerse.slice(0, 2),
    byVerse.slice(2, 4),
    byVerse.slice(4),
  ])

  const [other] = await call(readList, 30, 'RANK')
  step('another order stays, with the real date', other, [
    ...byDeezer.slice(0, 3),
    'First (Deluxe) 2022',
    'Oldest 2010',
  ])

  step('Featured in stays', await call(readList, 30, 'RELEASE_DATE', 'FEATURED'), [byDeezer])

  step('an album page has its own date', await call(readAlbum, '1'), '2018-01-01T00:00:00.000Z')

  await load()
  lookedUp.length = 0
  await call(readList, 30, 'RELEASE_DATE')
  step('the dates are remembered', lookedUp, [])

  await call(clickSwitch, 'tweaks')
  step('off: the original date', await call(readAlbum, '1'), '2010-01-01T00:00:00.000Z')
  step('off: as Deezer has it', await call(readList, 30, 'RELEASE_DATE'), [byDeezer])
}

app
  .whenReady()
  .then(main)
  .then(() => app.exit(0))
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
