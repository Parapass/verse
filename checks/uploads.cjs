// Uploads under My MP3s. Run with Electron and a temporary --user-data-dir;
// needs ffmpeg. The page is a stand-in for My MP3s: its file input, and a
// handler on the root like React's.
const { app, BrowserWindow, session } = require('electron')
const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const renderer = require('../app/renderer.cjs')

const LABEL = 'Select audio files to upload'

const PAGE = `<!doctype html>
<div id="page_player">
  <div>
    <div><button title="Add to playlist">+</button></div>
    <div></div>
  </div>
</div>
<div id="root"></div>`

/** Runs in the page: the player, and Deezer's side of the uploads. */
function setUpPage() {
  window.dzPlayer = {
    getCurrentSong: () => ({}),
    getPosition: () => 1,
    isPlaying: () => false,
  }

  /** What reached Deezer's uploader, and what each file picker would accept. */
  window.uploaded = []
  window.pickers = []

  const root = document.querySelector('#root')

  window.show = () => {
    root.innerHTML = `
      <div data-testid="toolbar">
        <div>
          <input type="file" style="display:none" multiple accept="audio/mp3,audio/mpeg" data-testid="upload-file">
          <div id="around"><button class="own">Upload your MP3s</button></div>
        </div>
      </div>`
  }
  window.show()

  root.addEventListener('change', (event) => {
    for (const file of event.target.files) {
      if (file.type && 'audio/mp3,audio/mpeg'.includes(file.type)) window.uploaded.push(file)
    }
  })
  root.addEventListener('click', (event) => {
    if (event.target.closest('#around')) document.querySelector('[data-testid=upload-file]').click()
  })

  // Note the picker instead of opening it.
  document.addEventListener(
    'click',
    (event) => {
      if (event.target.type !== 'file') return
      window.pickers.push(event.target.accept)
      event.preventDefault()
    },
    true,
  )
}

/** Runs in the page: pick [name, base64, type] files. */
function pickFiles(files) {
  const data = new DataTransfer()
  for (const [name, base64, type] of files) {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    data.items.add(new File([bytes], name, { type }))
  }

  const input = document.querySelector('[data-testid=upload-file]')
  input.files = data.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

/** Runs in the page: switch the module on or off in Verse settings. */
function setModule(on) {
  const root = document.querySelector('#verse-root').shadowRoot
  const find = () => root.querySelector('input[data-module=tweaks]')

  if (!find()) {
    root.querySelector('[title="Verse settings"]').click()
    const tabs = [...root.querySelectorAll('#prefs nav button')]
    tabs.find((tab) => tab.textContent === 'Modules').click()
  }
  if (find().checked !== on) find().click()

  root.querySelector('#prefs').close()
}

/** Runs in the page: fill in [title, artist] pairs, null to keep a title, and
 *  press a button. Returns the files that were asked about. */
function answerQuestion(names, choice) {
  const dialog = document.querySelector('#verse-root').shadowRoot.querySelector('#uploadNames')
  const files = [...dialog.querySelectorAll('legend')].map((legend) => legend.textContent)
  const songs = [...dialog.querySelectorAll('fieldset')]

  names.forEach(([title, artist], i) => {
    const [titleInput, artistInput] = songs[i].querySelectorAll('input')
    if (title !== null) titleInput.value = title
    artistInput.value = artist
  })

  const buttons = [...dialog.querySelectorAll('button')]
  buttons.find((button) => button.textContent === choice).click()
  return files
}

const GATEWAY = {
  'deezer.getUserData': { USER: { USER_ID: 1 }, checkForm: 'x' },
  'personal_song.getList': {
    data: [
      { SNG_ID: '-7', ART_NAME: 'From My MP3s' },
      { SNG_ID: '-8', SNG_TITLE: 'Töne', ART_NAME: 'Tester' },
    ],
  },
}

function respond(request) {
  const url = new URL(request.url)
  if (url.pathname === '/') return new Response(PAGE, { headers: { 'Content-Type': 'text/html' } })

  const results = GATEWAY[url.searchParams.get('method')]
  return new Response(JSON.stringify(results ? { error: [], results } : {}))
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function step(name, actual, expected) {
  assert.deepEqual(actual, expected, name)
  console.log('ok', name)
}

/** The files to upload, as base64. */
function makeFiles(dir) {
  const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args])
  const make = (name, ...args) => {
    const file = path.join(dir, name)
    ffmpeg(...args, file)
    return fs.readFileSync(file).toString('base64')
  }

  // The right side is half as loud as the left.
  const tone = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=20,pan=stereo|c0=c0|c1=0.5*c0']
  const short = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2:sample_rate=48000']

  const cover = path.join(dir, 'cover.jpg')
  ffmpeg('-f', 'lavfi', '-i', 'color=red:s=64x64', '-frames:v', '1', cover)
  const withCover = ['-i', cover, '-map', '0', '-map', '1', '-c:v', 'copy', '-disposition:v', 'attached_pic']
  const tags = ['-metadata', 'title=Töne', '-metadata', 'artist=Tester', '-metadata', 'album=Checks']

  return {
    tagged: make('tagged.m4a', ...tone, ...withCover, '-c:a', 'aac', ...tags),
    untagged: make('untagged.m4a', ...short, '-ac', '1', '-c:a', 'aac'),
    lossless: make('lossless.m4a', ...tone, '-c:a', 'alac'),
    taggedMp3: make('tagged.mp3', ...tone, '-t', '1', '-metadata', 'artist=Tester'),
    untaggedMp3: Buffer.from('mp3').toString('base64'),
    broken: Buffer.from('nothing').toString('base64'),
  }
}

async function main(dir) {
  const files = makeFiles(dir)

  const isolated = session.fromPartition('verse-upload-test')
  isolated.protocol.handle('https', respond)

  const window = new BrowserWindow({
    show: false,
    width: 1200,
    height: 800,
    webPreferences: { session: isolated, contextIsolation: true, backgroundThrottling: false },
  })

  // ------------------------------------------------------------- helpers

  const run = (code) => window.webContents.executeJavaScript(code)
  /** Run one of the functions above in the page. */
  const call = (fn, ...args) => run(`(${fn})(...${JSON.stringify(args)})`)

  const inVerse = (selector) => `document.querySelector('#verse-root').shadowRoot.querySelector('${selector}')`
  const message = `${inVerse('#upload')}.textContent`
  const dialog = inVerse('#uploadNames')
  const label = `document.querySelector('.own').textContent`

  async function until(name, code) {
    for (let i = 0; i < 300; i++) {
      if (await run(code)) return
      await wait(100)
    }
    throw Error(`Failed: ${name}: ${await run(message)}`)
  }

  /** Pick files, after forgetting what was uploaded before. */
  async function pick(...list) {
    await run('uploaded.length = 0')
    await call(pickFiles, list)
  }

  async function answer(names, choice = 'Upload') {
    await until('question', `${dialog}.open`)
    return call(answerQuestion, names, choice)
  }

  const uploadedNames = () => run('uploaded.map((file) => file.name)')

  /** Save an uploaded file, and read it with ffprobe. */
  async function probe(i) {
    const bytes = await run(`uploaded[${i}].arrayBuffer().then((buffer) => [...new Uint8Array(buffer)])`)
    const file = path.join(dir, `${i}.mp3`)
    fs.writeFileSync(file, Buffer.from(bytes))

    const args = ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]
    return { file, ...JSON.parse(execFileSync('ffprobe', args)) }
  }

  /** How loud one side of a file is, in dB. */
  function loudness(file, channel) {
    const filter = `pan=mono|c0=c${channel},volumedetect`
    const { stderr } = spawnSync('ffmpeg', ['-i', file, '-af', filter, '-f', 'null', '-'])
    return Number(/mean_volume: (\S+)/.exec(stderr)[1])
  }

  // ---------------------------------------------------------- the button

  await window.webContents.loadURL('https://www.deezer.com/')
  await call(setUpPage)
  await run(renderer())

  await until('label', `${label} === '${LABEL}'`)
  await run(`document.querySelector('.own').click()`)
  step('one button, one picker, for both', await run('pickers'), ['audio/mp3,audio/mpeg,.m4a,audio/mp4,audio/x-m4a'])
  step('no second button', await run(`document.querySelectorAll('[data-testid=toolbar] button').length`), 1)

  await call(setModule, false)
  step('off: Deezer’s own again', await run(`[${label}, document.querySelector('[data-testid=upload-file]').accept]`), [
    'Upload your MP3s',
    'audio/mp3,audio/mpeg',
  ])

  await call(setModule, true)
  await until('label again', `${label} === '${LABEL}'`)

  // ---------------------------------------------------------- converting

  await pick(['plain.mp3', files.taggedMp3, 'audio/mpeg'])
  await until('plain', 'uploaded.length === 1')
  step('an MP3 that names its artist goes straight to Deezer', await uploadedNames(), ['plain.mp3'])

  await pick(
    ['My #1.m4a', files.tagged, 'audio/mp4'],
    ['mono.M4A', files.untagged, 'audio/x-m4a'],
    ['old.mp3', files.untaggedMp3, 'audio/mpeg'],
  )
  step(
    'asks about the files without an artist',
    await answer([
      [null, 'Someone'],
      ['Older', 'Ännother'],
    ]),
    ['mono.M4A', 'old.mp3'],
  )
  await until('converted', 'uploaded.length === 3')
  step('all go to Deezer together, as MP3', await run('uploaded.map((file) => [file.name, file.type])'), [
    ['My 1.mp3', 'audio/mpeg'],
    ['mono.mp3', 'audio/mpeg'],
    ['old.mp3', 'audio/mpeg'],
  ])

  const first = await probe(0)
  const second = await probe(1)
  const sound = first.streams.find((stream) => stream.codec_type === 'audio')
  const near = (actual, expected) => Math.abs(actual - expected) < 0.2

  step(
    'stereo, 320 kbps',
    [sound.codec_name, sound.channels, sound.sample_rate, sound.bit_rate],
    ['mp3', 2, '44100', '320000'],
  )
  step('as long as before', [near(first.format.duration, 20), near(second.format.duration, 2)], [true, true])

  const { title, artist, album } = first.format.tags
  step('with its tags', [title, artist, album], ['Töne', 'Tester', 'Checks'])
  step(
    'and its cover',
    first.streams.some((stream) => stream.codec_name === 'mjpeg' && stream.width === 64),
    true,
  )
  await until(
    'the kept cover',
    `new Promise((resolve) => {
      const request = indexedDB.open('verse-covers')
      request.onsuccess = () => {
        const keys = request.result.transaction('covers').objectStore('covers').getAllKeys()
        keys.onsuccess = () => resolve(keys.result.join() === '-8')
      }
    })`,
  )
  step('which Verse keeps for the uploaded song', true, true)
  step('with the names given', [second.format.tags.title, second.format.tags.artist], ['mono', 'Someone'])

  // No sound in this one for ffprobe, so find the names in its bytes.
  const older = await run(`uploaded[2].arrayBuffer().then((buffer) => [...new Uint8Array(buffer)])`)
  const hasText = (text) => Buffer.from(older).includes(Buffer.from(text, 'utf16le'))
  step('an MP3 too', [hasText('Older'), hasText('Ännother')], [true, true])

  const difference = loudness(first.file, 0) - loudness(first.file, 1)
  step('and each side its own sound', Math.abs(difference - 6) < 0.5, true)

  await pick(
    ['lossless.m4a', files.lossless, 'audio/mp4'],
    ['bad.m4a', files.broken, 'audio/mp4'],
    ['mono.m4a', files.untagged, 'audio/mp4'],
  )
  step(
    'not about a broken one',
    await answer([
      [null, ''],
      [null, ''],
    ]),
    ['lossless.m4a', 'mono.m4a'],
  )
  await until('the good one', 'uploaded.length === 1')
  const failures = (await run(message)).split('\n')
  step(
    'others are named, and the rest goes on',
    failures.map((line) => line.slice(0, 21)),
    ['lossless.m4a can’t be', 'bad.m4a can’t be read'],
  )

  // -------------------------------------------- picking more, and leaving

  await pick(['a.m4a', files.tagged, 'audio/mp4'])
  await call(pickFiles, [
    ['more.mp3', files.untaggedMp3, 'audio/mpeg'],
    ['b.m4a', files.untagged, 'audio/mp4'],
  ])
  await answer([
    [null, 'A'],
    [null, 'B'],
  ])
  await until('both picks', 'uploaded.length === 3')
  step('files picked meanwhile are uploaded too', await uploadedNames(), ['a.mp3', 'more.mp3', 'b.mp3'])

  await pick(['Push [2459436294].m4a', files.untagged, 'audio/mp4'])
  await until('question', `${dialog}.open`)
  step('suggests the title', await run(`[...${dialog}.querySelectorAll('input')].map((input) => input.value)`), [
    'Push',
    '',
  ])
  await answer([], 'Cancel upload')
  await wait(1500)
  step('cancelling uploads nothing', await uploadedNames(), [])

  await pick(['a.m4a', files.tagged, 'audio/mp4'])
  await run(`document.querySelector('#root').innerHTML = ''`)
  await until('kept', `${message}.startsWith('Ready')`)
  await run('show()')
  await until('later', 'uploaded.length === 1')
  step('leaving the page only delays it', await uploadedNames(), ['a.mp3'])

  // ------------------------------------------- the artist while it plays

  /** The artists of a song, read as Deezer's desktop app does for the system. */
  function readArtists(song) {
    window.playing = song
    const current = window.dzPlayer.getCurrentSong()
    return current.ARTISTS?.map((artist) => artist.ART_NAME) || [current.ART_NAME || '']
  }
  const upload = { SNG_ID: -5, ARTISTS: [], ART_NAME: 'Tester' }
  const duet = { SNG_ID: -6, ARTISTS: [{ ART_NAME: 'A' }, { ART_NAME: 'B' }], ART_NAME: 'A' }

  await call(setModule, false)
  await run(`
    window.playing = {}
    dzPlayer.getCurrentSong = () => ({ ...playing })
    0`)
  step('the fault: no artist', await call(readArtists, upload), [])

  await call(setModule, true)
  step('an upload keeps its artist', await call(readArtists, upload), ['Tester'])
  step('several artists stay', await call(readArtists, duet), ['A', 'B'])
  step('other songs stay as they are', await call(readArtists, { ...upload, SNG_ID: 5 }), [])

  const nameless = { SNG_ID: -7, ARTISTS: [], ART_NAME: '' }
  await call(readArtists, nameless)
  await until('looked up', `dzPlayer.getCurrentSong().ARTISTS.length`)
  step('a missing name comes from My MP3s', await call(readArtists, nameless), ['From My MP3s'])
}

app
  .whenReady()
  .then(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verse-m4a-'))
    try {
      await main(dir)
    } finally {
      fs.rmSync(dir, { recursive: true })
    }
    app.quit()
  })
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
