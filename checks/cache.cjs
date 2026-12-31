// Run in a temporary Electron profile: saved lyrics in the real IndexedDB, and
// the page using them. All network responses are fixtures.
const { app, BrowserWindow, session } = require('electron')
const assert = require('node:assert/strict')

const DAY = 86400000

const PAGE = `
<div id="page_player">
  <div>
    <div><button title="Add to playlist">+</button></div>
    <div></div>
  </div>
</div>`

// Stands in for Spicy Lyrics' own script. It asks `respond` below.
const SDK = `
  export const createClient = () => ({
    search: async () => {
      const answer = await fetch('https://fixture.test/spicy').then((response) => response.json())
      if (answer.broken) throw { status: 429 }
      window.fixture = answer
      return { results: answer.text ? [{ id: 'x'.repeat(22), tier: 'exact' }] : [] }
    },
    getLyrics: async (id) => /^r/.test(id) ? fetch('https://fixture.test/linked').then((response) => response.json()) : window.fixture.still ? {
      Type: 'Static', source: 'apple_music', SongWriters: ['Writer'],
      Lines: window.fixture.text.split('|').map((Text) => ({ Text })),
    } : ({
      source: 'spicy_lyrics',
      Content: [{ StartTime: 0, EndTime: 9, Text: window.fixture.text }],
    }),
  })`

const ISRC = 'QZABC2400001'
const PLAYER = `
  window.dzPlayer = {
    getCurrentSong: () => ({ SNG_ID: 1, SNG_TITLE: 'Song', ART_NAME: 'Artist', DURATION: 120, ISRC: window.isrc }),
    getPosition: () => 1,
    isPlaying: () => false,
  };`
const ADD_KEY = `localStorage.setItem('verse.desktop.publishableKey', 'sl_pk_example_only_not_a_key')`
const REMOVE_KEY = `localStorage.removeItem('verse.desktop.publishableKey')`

// ------------------------------------------------------------ the network

/** Who was asked for lyrics, in order. */
const asked = []

/** What they answer: Spicy's `text`, or an error when `broken`. */
const answers = { text: 'First sync', broken: false, deezer: true, translation: null }
/** The language Deezer was last asked for. */
let language = ''
/** Who lrc.red was told is asking. */
let client = ''

const json = (value) =>
  new Response(JSON.stringify(value), {
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': 'https://www.deezer.com',
      'Access-Control-Allow-Headers': 'authorization,content-type,accept-language',
    },
  })

function respond(request) {
  const { hostname, pathname } = new URL(request.url)

  if (hostname === 'cdn.spicylyrics.org') {
    return new Response(SDK, {
      headers: { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' },
    })
  }

  if (pathname === '/linked') {
    asked.push('linked')
    const Content = answers.linked ? [{ StartTime: 0, EndTime: 9, Text: answers.linked }] : []
    return json({ source: 'apple_music', Content })
  }
  if (hostname === 'fixture.test') {
    asked.push('spicy')
    return json({ text: answers.text, broken: answers.broken, still: answers.still })
  }

  if (hostname === 'auth.deezer.com') return json({ jwt: 'guest' })

  if (hostname === 'pipe.deezer.com') {
    if (request.method === 'POST') {
      asked.push('deezer')
      language = request.headers.get('accept-language')
    }
    const line = { line: 'From Deezer', lineTranslated: answers.translation, milliseconds: 0, duration: 9000 }
    const lyrics = answers.deezer ? { synchronizedLines: [line] } : null
    return json({ data: { track: { lyrics } } })
  }

  if (hostname === 'lrc.red') {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'x-client-id' }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    asked.push('lrc.red')
    client = request.headers.get('x-client-id')
    return new Response(answers.red || '', { status: answers.red ? 200 : 404, headers })
  }

  if (pathname !== '/') return json({})
  return new Response(PAGE, { headers: { 'Content-Type': 'text/html' } })
}

// ------------------------------------------------------------ in the page

/** Make the saved lyrics of the song this many days older. */
function ageSaved(ms) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('verse-lyrics', 1)
    opening.onerror = reject
    opening.onsuccess = () => {
      const db = opening.result
      const change = db.transaction('songs', 'readwrite')
      const songs = change.objectStore('songs')

      const reading = songs.get('1')
      reading.onsuccess = () => {
        const entry = reading.result
        entry.at -= ms
        entry.got -= ms
        songs.put(entry)
      }
      change.oncomplete = () => {
        db.close()
        resolve()
      }
    }
  })
}

/** Forget all saved lyrics. */
function clearSaved() {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('verse-lyrics', 1)
    opening.onerror = reject
    opening.onsuccess = () => {
      const db = opening.result
      const change = db.transaction('songs', 'readwrite')
      change.objectStore('songs').clear()
      change.oncomplete = () => {
        db.close()
        resolve()
      }
    }
  })
}

// -------------------------------------------------------------- the steps

function step(name, actual, expected) {
  assert.deepEqual(actual, expected, name)
  console.log('ok', name)
}

async function main() {
  const isolated = session.fromPartition('verse-cache-test')
  isolated.protocol.handle('https', respond)

  const win = new BrowserWindow({
    show: false,
    webPreferences: { session: isolated, contextIsolation: true, backgroundThrottling: false },
  })
  const run = (code) => win.webContents.executeJavaScript(code)

  const age = (days) => run(`(${ageSaved})(${days * DAY})`)
  const clear = () => run(`(${clearSaved})()`)

  /** Loads the page afresh and gives the lyrics shown and who was asked. */
  async function open(key = true, isrc = '') {
    asked.length = 0
    await win.webContents.loadURL('https://www.deezer.com/')
    await run(`window.isrc = '${isrc}';` + PLAYER + (key ? ADD_KEY : REMOVE_KEY))

    await run(require('../app/renderer.cjs')())
    await new Promise((resolve) => setTimeout(resolve, 1500))

    const shown = await run(`document.querySelector('#verse-root').shadowRoot.querySelector('#lines').textContent`)
    return { shown, asked: [...asked] }
  }

  // Without a key, and then with one.
  step('no key: Deezer', await open(false), { shown: 'From Deezer', asked: ['deezer'] })
  step('no key, again: nobody is asked', await open(false), { shown: 'From Deezer', asked: [] })
  step('a key was added: Spicy is asked', await open(), { shown: 'First sync', asked: ['spicy'] })
  step('kept', await open(), { shown: 'First sync', asked: [] })

  // Saved lyrics are looked up again after 14 days.
  answers.text = 'Better sync'
  await age(13)
  step('13 days', await open(), { shown: 'First sync', asked: [] })

  await age(1)
  answers.broken = true
  step('14 days, but the check fails', await open(), { shown: 'First sync', asked: ['spicy', 'deezer'] })

  answers.broken = false
  step('14 days: the better sync', await open(), { shown: 'Better sync', asked: ['spicy'] })

  await age(14)
  answers.text = ''
  step('gone from Spicy: kept', await open(), { shown: 'Better sync', asked: ['spicy', 'deezer'] })
  step('and counted as checked', await open(), { shown: 'Better sync', asked: [] })

  // But not longer than 30 days after it came.
  await age(16)
  step('30 days: deleted', await open(), { shown: 'From Deezer', asked: ['spicy', 'deezer'] })

  // Text without times, once nobody has a sync.
  await clear()
  Object.assign(answers, { still: true, text: 'One|Two||Three' })
  step('not synced: Deezer goes first', (await open()).shown, 'From Deezer')
  await clear()
  answers.deezer = false
  const text = { shown: 'OneTwoThreeWritten by: Writer', asked: ['spicy', 'deezer'] }
  step('not synced: the text', await open(), text)
  step('not synced: asked again, for a sync', await open(), text)
  step(
    'not synced: said beside the source, nothing to press, and there to scroll',
    await run(`(() => {
      const root = document.querySelector('#verse-root').shadowRoot
      const lines = root.querySelector('#lines')
      return [root.querySelector('#source').textContent, lines.querySelectorAll('button').length, lines.className]
    })()`),
    ['Apple Music · Not synced', 0, 'plain unsynced'],
  )
  Object.assign(answers, { still: false, deezer: true })

  // By hand, above the lyrics and from the settings.
  await clear()
  answers.text = 'Old sync'
  await open()
  answers.text = 'New sync'
  /** Presses a button on a settings page, and gives the lyrics after that. */
  const press = async (page, label, times = 1) => {
    asked.length = 0
    await run(`(async () => {
      const root = document.querySelector('#verse-root').shadowRoot
      const button = (text, all) => [...root.querySelectorAll(all)].find((b) => b.textContent === text)
      root.querySelector('#settings, [aria-label="Verse settings"]')?.click()
      button(${JSON.stringify(page)}, '#prefs nav button').click()
      const target = button(${JSON.stringify(label)}, '#fields button')
      for (let i = 0; i < ${times}; i++) target.click()
      await new Promise((resolve) => setTimeout(resolve, 1200))
    })()`)
    const shown = await run(`document.querySelector('#verse-root').shadowRoot.querySelector('#lines').textContent`)
    return { shown, asked: [...asked] }
  }
  step(
    'the song offset is on the Lyrics page, without import and refetch',
    await run(`(() => {
      const root = document.querySelector('#verse-root').shadowRoot
      root.querySelector('#settings').click()
      const texts = (all) => [...root.querySelectorAll(all)].map((e) => e.textContent)
      const found = [
        !!root.querySelector('#fields .offset'),
        texts('#fields button').some((text) => /import|refetch/i.test(text)),
        texts('#prefs nav button').includes('This song'),
      ]
      root.querySelector('#prefs').close()
      return found
    })()`),
    [true, false, false],
  )
  const refetch = async (id = 'refetch') => {
    asked.length = 0
    await run(`document.querySelector('#verse-root').shadowRoot.querySelector('#${id}').click()`)
    await new Promise((resolve) => setTimeout(resolve, 1200))
    const shown = await run(`document.querySelector('#verse-root').shadowRoot.querySelector('#lines').textContent`)
    return { shown, asked: [...asked] }
  }
  const buttons = () =>
    run(`['refetch', 'remove'].filter((id) =>
      !document.querySelector('#verse-root').shadowRoot.querySelector('#' + id).hidden)`)
  step('without an import: refetch', await buttons(), ['refetch'])
  const imported = { rows: [{ start: 0, end: 9, text: 'Imported', words: [] }] }
  await run(`localStorage.setItem('verse.ttml.1', ${JSON.stringify(JSON.stringify(imported))})`)
  step('imported lyrics come first', await open(), { shown: 'Imported', asked: [] })
  step('with an import: remove', await buttons(), ['remove'])
  step('Remove refetches', await refetch('remove'), { shown: 'New sync', asked: ['spicy'] })
  step('the import is gone', await run(`localStorage.getItem('verse.ttml.1')`), null)
  step('and refetch is back', await buttons(), ['refetch'])
  answers.text = 'Newer sync'
  step('Refetch lyrics', await refetch(), { shown: 'Newer sync', asked: ['spicy'] })
  step('the new ones are kept', await open(), { shown: 'Newer sync', asked: [] })
  answers.text = 'Newest sync'
  const all = 'Delete all'
  step('one press deletes nothing', await press('Lyrics', all), { shown: 'Newer sync', asked: [] })
  step('still kept', await open(), { shown: 'Newer sync', asked: [] })
  step('two presses: all deleted', await press('Lyrics', all, 2), { shown: 'Newest sync', asked: ['spicy'] })

  // Deezer stands in.
  answers.text = ''
  await clear()
  step('no sync on Spicy: Deezer', await open(), { shown: 'From Deezer', asked: ['spicy', 'deezer'] })

  await clear()
  answers.text = 'Spicy again'
  answers.broken = true
  step('Spicy down: Deezer', await open(), { shown: 'From Deezer', asked: ['spicy', 'deezer'] })

  answers.broken = false
  step('back: Spicy, as nothing was kept', await open(), { shown: 'Spicy again', asked: ['spicy'] })

  // Deezer's translation of a song from Spicy.
  await clear()
  answers.translation = 'Traduit'
  const translated = await open(true, ISRC)
  step('Spicy, translated by Deezer', translated.shown, 'Spicy againTraduit')
  step('everyone asked once', translated.asked.sort(), ['deezer', 'lrc.red', 'spicy'])
  step('in the language of the system', language, await run('navigator.language'))
  step('translation kept', await open(true, ISRC), { shown: 'Spicy againTraduit', asked: [] })

  // And without it, by the setting.
  const set = (on) =>
    run(`localStorage.setItem('verse.cfg', JSON.stringify({ version: 2, deezerTranslations: ${on} }))`)
  await set(false)
  step('Deezer translations off', await open(true, ISRC), { shown: 'Spicy again', asked: ['lrc.red'] })
  step('off, kept', await open(true, ISRC), { shown: 'Spicy again', asked: [] })
  await set(true)
  step('on again', (await open(true, ISRC)).shown, 'Spicy againTraduit')
  step('lrc.red is told who asks', /^Verse \(\+https:/.test(client), true)

  // One request serves both.
  await clear()
  answers.text = ''
  const both = await open(true, ISRC)
  step('Deezer, translated', both.shown, 'From DeezerTraduit')
  step('asked once', both.asked.filter((who) => who === 'deezer').length, 1)

  // The order of the sources, and turning them off.
  await clear()
  answers.translation = null
  answers.text = 'By the community'
  answers.red =
    '<tt xmlns="http://www.w3.org/ns/ttml"><body><div><p begin="1.0" end="9.0">From Apple</p></div></body></tt>'
  const order = (sources, sourcesOff = '') =>
    run(`localStorage.setItem('verse.cfg', ${JSON.stringify(JSON.stringify({ version: 2, sources, sourcesOff }))})`)
  const shows = async (name, text) => step(name, (await open(true, ISRC)).shown, text)
  const credited = 'From AppleLyrics from lrc.red'
  await shows('Spicy first', 'By the community')
  await order('deezer,spicy,apple')
  await shows('Deezer first replaces what was saved', 'From Deezer')
  step('kept', (await open(true, ISRC)).asked, [])
  await order('apple,deezer,spicy')
  await shows('Apple first', credited)
  await order('spicy,apple,deezer', 'spicy')
  step('Spicy off: still the saved one of Apple', (await open(true, ISRC)).shown, credited)
  await order('spicy,apple,deezer', 'spicy,apple')
  await shows('only Deezer', 'From Deezer')
  await order('spicy,apple,deezer', 'spicy,apple,deezer')
  await shows('all off', 'All lyrics sources are off. Turn one on in Verse settings, under LyricsRetry')
  await order('spicy,apple,deezer', 'apple')
  await run(`localStorage.setItem('verse.source.1', 'apple')`)
  await shows('one song prefers Apple, which is off', credited)
  await run(`localStorage.removeItem('verse.source.1')`)
  await shows('and no more', 'By the community')

  // By the controls in the settings.
  await order('spicy,apple,deezer')
  await open(true, ISRC)
  const control = async (code) => {
    await run(`(() => {
      const root = document.querySelector('#verse-root').shadowRoot
      if (!root.querySelector('#prefs').open) root.querySelector('#settings').click()
      const get = (name) => root.querySelector('#fields [data-source="' + name + '"]')
      const choose = (value) => {
        const select = root.querySelector('#fields select[aria-label="Preferred source"]')
        select.value = value
        select.dispatchEvent(new Event('change'))
      }
      ${code}
    })()`)
    await new Promise((resolve) => setTimeout(resolve, 900))
    return run(`document.querySelector('#verse-root').shadowRoot.querySelector('#lines').textContent`)
  }
  step('Deezer up once: no change', await control(`get('deezer↑').click()`), 'By the community')
  step('and to the top', await control(`get('deezer↑').click()`), 'From Deezer')
  step('Deezer off', await control(`get('deezer').click()`), 'By the community')
  step('this song: Apple', await control(`choose('apple')`), credited)
  step('this song: as the others', await control(`choose('')`), 'By the community')
  await order('spicy,apple,deezer')
  answers.red = ''

  // Copying /get-ttml, also when the lyrics came without the song's Spotify ID.
  const copy = async () => {
    await run(`navigator.copied = null; navigator.clipboard.writeText = async (text) => { navigator.copied = text }
      document.querySelector('#verse-root').shadowRoot.querySelector('#source').dispatchEvent(new MouseEvent('dblclick'))`)
    await new Promise((resolve) => setTimeout(resolve, 500))
    return run(
      `[navigator.copied, document.querySelector('#verse-root').shadowRoot.querySelector('#source').textContent]`,
    )
  }
  const COPIED = ['/get-ttml id:' + 'x'.repeat(22), 'Copied!']
  await clear()
  await open()
  step('copy with the ID', await copy(), COPIED)
  await clear()
  await order('deezer,spicy,apple')
  step('Deezer first asks nobody for the ID', await open(), { shown: 'From Deezer', asked: ['deezer'] })
  step('copy looks for it', await copy(), COPIED)
  answers.text = ''
  await clear()
  await open()
  step('not on Spotify', await copy(), [null, 'Not found on Spotify'])
  answers.broken = true
  await open()
  step('could not be asked', await copy(), [null, 'Could not look it up'])
  Object.assign(answers, { text: 'By the community', broken: false })
  await order('spicy,apple,deezer')

  // A Spotify track of the user's choice, for this song only.
  await clear()
  await open()
  const REMIX = 'r'.repeat(22)
  const linkTo = (text) =>
    control(`{
      const row = root.querySelector('#fields input[aria-label="Spotify link"]')
      row.value = ${JSON.stringify(text)}
      row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    }`)
  const rows = () =>
    run(`(() => {
      const root = document.querySelector('#verse-root').shadowRoot
      const row = root.querySelector('#fields input[aria-label="Spotify link"]').parentElement
      const others = !!root.querySelector('#fields select[aria-label="Preferred source"]')
      return [row.querySelector('[role=status]').textContent, row.querySelectorAll('button').length, others]
    })()`)
  answers.linked = 'The remix'
  step('not a track: nothing changes', await linkTo('https://open.spotify.com/album/' + REMIX), 'By the community')
  step('and it says so', await rows(), ['That is not a link to a Spotify track.', 1, true])
  asked.length = 0
  step('a linked track', await linkTo(`https://open.spotify.com/track/${REMIX}?si=1`), 'The remix')
  step('only that one was asked for', asked, ['linked'])
  step('it can be removed, and has one source', await rows(), ['', 2, false])
  if (process.env.PICTURE) {
    await run(`document.querySelector('#verse-root').shadowRoot.querySelector('#fields .offset').scrollIntoView()`)
    await new Promise((resolve) => setTimeout(resolve, 300))
    require('node:fs').writeFileSync(process.env.PICTURE, (await win.webContents.capturePage()).toPNG())
  }
  step('kept', await open(), { shown: 'The remix', asked: [] })
  answers.linked = ''
  await clear()
  step(
    'no sync there: nothing else instead',
    (await open()).shown,
    'No synced lyrics for the linked Spotify trackRetry',
  )
  step('removed: as before', await press('Lyrics', 'Remove'), { shown: 'By the community', asked: ['spicy'] })
  step('the link is gone', await run(`localStorage.getItem('verse.spotify.1')`), null)

  // No lyrics anywhere.
  await clear()
  answers.text = ''
  answers.deezer = false
  answers.broken = true
  step('down, and nothing on Deezer', (await open()).shown, 'No synced lyrics found for this songRetry')

  answers.broken = false
  step('nowhere', (await open()).shown, 'No synced lyrics on Spicy Lyrics or DeezerRetry')

  const { shown } = await open(false)
  step('no key, nor on Deezer', /^Add your Spicy Lyrics client key/.test(shown), true)
}

app
  .whenReady()
  .then(main)
  .then(() => app.exit(0))
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
