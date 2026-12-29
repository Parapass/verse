// Run with Electron and a temporary --user-data-dir. Community mods, from a
// temporary folder: off at first, then switched on, off and failing.
const { app, BrowserWindow, session } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const config = fs.mkdtempSync(path.join(app.getPath('userData'), 'config-'))
process.env.XDG_CONFIG_HOME = process.env.APPDATA = config
const mods = require('../app/mods.cjs')
const folder = mods.folder()
fs.mkdirSync(folder, { recursive: true })
for (const name of ['discord-link.js', 'word-count.js'])
  fs.copyFileSync(path.join(__dirname, '../examples/mods', name), path.join(folder, name))
fs.writeFileSync(path.join(folder, 'throws.js'), "// @name Throws\nverse.style('b{}');throw Error('on purpose')")
fs.writeFileSync(path.join(folder, 'late.js'), "// @name Late\nverse.on('track',()=>{throw Error('later')})")
fs.writeFileSync(path.join(folder, 'syntax.js'), 'let x =')
fs.writeFileSync(
  path.join(folder, 'numbers.js'),
  'window.asked=[];verse.addTrackNumbers(async(ids)=>{asked.push(ids);return{88:1234567}},"Plays")',
)
fs.writeFileSync(
  path.join(folder, 'state.js'),
  "verse.storage.set('n',verse.storage.get('n',0)+1);verse.track.title='changed';window.state=[verse.storage.get('n'),verse.track.title,verse.version]",
)

const item = '<li><button><svg data-testid="ShareIcon"><path/></svg><span>Share</span></button></li>'
const page = `<!doctype html><div class="page-topbar"></div><div role="grid"><div role="row" id="row"><button id="dots" aria-label="View menu" aria-expanded="false" aria-controls="pop"></button></div>
<div role="row" id="song"><div id="columns"><div role="gridcell"><div>Title</div><div><button aria-haspopup="dialog"></button></div></div></div></div></div>
<div id="pop" class="chakra-popover__content"><ul>${item}</ul></div>
<div id="page_player"><div><div><button title="Add to playlist">+</button></div><div></div></div></div>
<script>document.getElementById('row').__reactFiber$x={memoizedProps:{value:{item:'track',itemId:'77'}}}
window.setSong=(id)=>{document.getElementById('song').__reactFiber$x={memoizedProps:{value:{item:'track',itemId:id}}}}
setSong('88')
window.song={SNG_ID:1,SNG_TITLE:'Song',ART_NAME:'Artist',DURATION:120}
window.dzPlayer={getCurrentSong:()=>window.song,getPosition:()=>1,isPlaying:()=>false}
Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{window.copied=t}}})</script>`

app
  .whenReady()
  .then(async () => {
    const isolated = session.fromPartition('verse-mods-test')
    isolated.protocol.handle('https', (request) =>
      request.url === 'https://www.deezer.com/'
        ? new Response(page, { headers: { 'Content-Type': 'text/html' } })
        : new Response('{}', { status: 404 }),
    )
    const win = new BrowserWindow({
      show: false,
      webPreferences: { session: isolated, contextIsolation: true, backgroundThrottling: false },
    })
    const run = (code) => win.webContents.executeJavaScript(code)
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const root = "document.querySelector('#verse-root').shadowRoot"
    async function open() {
      await win.loadURL('https://www.deezer.com/')
      await run(`localStorage['verse.ttml.1']=JSON.stringify([{at:0,end:9,text:'One two three',words:[]}]);void 0`)
      await run(require('../app/renderer.cjs')())
      await mods.attach(win.webContents)
      await run(
        `document.querySelector('.page-topbar button').click();[...${root}.querySelectorAll('#prefs nav button')].find(b=>b.textContent==='Modules').click()`,
      )
      await sleep(800)
    }
    const flip = (id) => run(`${root}.querySelector('input[data-module="mod:${id}"]').click()`).then(() => sleep(100))
    const text = (id) => run(`${root}.querySelector('input[data-module="mod:${id}"]').closest('label').textContent`)
    const sheets = () => run(`${root}.adoptedStyleSheets.length`)
    const badge = () => run(`document.querySelector('.wordCount')?.textContent??null`)
    /** The mods' items in a menu opened now, once Verse's own is there. */
    const menu = () =>
      run(`(async () => {
        document.querySelectorAll('#pop li[data-verse-item]').forEach((item) => item.remove())
        document.querySelector('#dots').click()
        for (let i = 0; i < 100 && !document.querySelector('#pop li[data-verse-item=details]'); i++)
          await new Promise((resolve) => setTimeout(resolve, 20))
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 50)))
        return [...document.querySelectorAll('#pop li[data-verse-item^=mod]')].map((item) => item.textContent)
      })()`)
    const ok = (name, actual, expected) => (assert.deepEqual(actual, expected, name), console.log('ok', name))

    await open()
    ok('listed, all off', await run(`[...${root}.querySelectorAll('input[data-module^="mod:"]')].map(i=>i.checked)`), [
      false,
      false,
      false,
      false,
      false,
      false,
    ])
    ok('nothing has run', [await badge(), await run('window.state??null'), await menu()], [null, null, []])
    assert.match(await run(`${root}.querySelector('#fields').textContent`), /syntax\.js could not be loaded/)
    const before = await sheets()

    // Numbers beside songs. A row used again for another song loses its number.
    const number = () => run(`document.querySelector('#columns').getAttribute('data-verse-number')`)
    const reuse = (id) =>
      run(`setSong('${id}');document.querySelector('#song [role=gridcell] div').textContent='${id}'`).then(() =>
        sleep(250),
      )
    await flip('numbers')
    ok('a number beside a song', await number(), (1234567).toLocaleString())
    await reuse('99')
    ok('none for another song', await number(), '-')
    await reuse('-5')
    ok('nor for a local song, which is not asked for', await number(), '-')
    await reuse('88')
    ok(
      'back, each asked for once',
      [await number(), await run('asked')],
      [(1234567).toLocaleString(), [['88'], ['99']]],
    )
    // The desktop app has its page after a #.
    const place = (name) => `${root}.querySelector('#fields [data-setting="numbers${name}"] input')`
    const go = (page) => run(`location.hash='#/us/${page}';void 0`).then(() => reuse('88'))
    const shown = (1234567).toLocaleString()
    await go('playlist/1')
    ok('in playlists', await number(), shown)
    await run(place('Playlists') + '.click()')
    ok('not in playlists when they are off', await number(), null)
    await reuse('55')
    ok('and nothing is asked for there', await run('asked.flat().includes("55")'), false)
    for (const page of ['album/1', 'library/loved', 'artist/1', 'charts']) {
      await go(page)
      ok('still in ' + page, await number(), shown)
    }
    await go('playlist/1')
    ok('gone again in the next playlist', await number(), null)
    await run(place('Playlists') + '.click()')
    ok('back when they are on', await number(), shown)
    await run(`location.hash='';void 0`)
    await flip('numbers')
    ok('gone when turned off', [await number(), await run(`!!${place('Albums')}`)], [null, false])

    await flip('word-count')
    await run(`${root}.querySelector('#preview').click()`)
    await run(`window.song={...song,SNG_ID:2};void 0`)
    await run(`localStorage['verse.ttml.2']=JSON.stringify([{at:0,end:9,text:'One two three four',words:[]}]);void 0`)
    await sleep(900)
    ok('lyrics event', await badge(), '4 words')
    await flip('word-count')
    ok('switched off, cleaned up', [await badge(), await sheets()], [null, before])

    await flip('discord-link')
    ok('menu item', await menu(), ['Copy link without preview'])
    await run(`document.querySelector('#pop li[data-verse-item^=mod] button').click()`)
    ok('gets the track', await run('window.copied'), '<https://www.deezer.com/track/77>')
    await flip('discord-link')
    ok('menu item gone', await menu(), [])

    await flip('state')
    ok('storage, and a copy of the track', await run('window.state'), [1, 'Song', 1])

    await flip('throws')
    assert.doesNotMatch(await text('throws'), /on purpose/)
    ok('a throwing mod is undone', await sheets(), before)
    await flip('late')
    await run(`window.song={...song,SNG_ID:3,SNG_TITLE:'Next'};void 0`)
    await sleep(800)
    assert.doesNotMatch(await text('late'), /later/)
    ok('Verse goes on when a mod throws', await run(`${root}.querySelector('article h2').textContent`), 'Next')

    await open()
    ok('still on after a restart', await run('window.state'), [2, 'Song', 1])
    app.exit(0)
  })
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
