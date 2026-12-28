// M4A uploads (module `uploads`): Deezer's upload button under My MP3s
// takes M4A too, and asks who made a song that doesn't say. Deezer only takes MP3,
// so files are converted here and then given to the page's own file input. Deezer
// uploads them; nothing here talks to a server.
import { Mp3Encoder } from '@breezystack/lamejs'
import { h } from '../shared/util.js'
import { coverIn, expectCovers } from './covers.js'
import { mountModule } from './core/modules.js'
import { say } from './core/notice.js'
import { closeOnBackdrop, root } from './core/shell.js'
import { fillArtists } from './upload-artists.js'
import { guessNames, mp3Name, nameMp3, readMp3, readTags, writeTags } from './m4a.js'

const INPUT = 'input[type=file][data-testid=upload-file][accept*="audio/mpeg"]'
const isM4a = (file) => /\.m4a$/i.test(file.name)
const LABEL = 'Select audio files to upload'
const RATE = 44100
const KBPS = 320
// Decoded, an hour takes about 1.3 GB of memory.
const MOST_MINUTES = 60

// ------------------------------------------------------- title and artist

const form = h('form', { method: 'dialog' })
const dialog = h('dialog', { id: 'uploadNames', 'aria-labelledby': 'uploadNamesTitle' }, form)
root.append(dialog)
closeOnBackdrop(dialog)
// Typing is not for Deezer's shortcuts.
for (const type of ['keydown', 'keypress', 'keyup']) dialog.addEventListener(type, (event) => event.stopPropagation())

/** What a file lacks: `{ title, artist }` to suggest, or null when it names its
 *  artist or can't be changed. */
async function missing(file) {
  try {
    const source = await file.arrayBuffer()
    const tags = isM4a(file) ? readTags(source) : readMp3(source)
    // Without a length it is no M4A file. convert() says what is wrong.
    if (!tags || tags.artist || (isM4a(file) && !(tags.duration <= MOST_MINUTES * 60))) return null
    const guess = guessNames(file.name)
    return { title: tags.title || guess.title, artist: guess.artist }
  } catch {
    return null
  }
}

/** Ask for the names of these [file, suggestion] pairs: a Map from file to
 *  names, or null when cancelled. */
function ask(songs) {
  const input = (label, value) =>
    h('input', { type: 'text', value, maxLength: 300, autocomplete: 'off', placeholder: label, 'aria-label': label })
  const rows = songs.map(([file, names]) => {
    const title = input('Title', names.title)
    const artist = input('Artist', names.artist)
    return { file, title, artist, node: h('fieldset', {}, h('legend', { textContent: file.name }), title, artist) }
  })
  form.replaceChildren(
    h('b', { id: 'uploadNamesTitle', textContent: 'Who is this by?' }),
    h('p', {
      class: 'hint',
      textContent:
        (songs.length > 1 ? 'These files don’t name their artist.' : 'This file doesn’t name its artist.') +
        ' Without one, scrobblers skip the song.',
    }),
    h('div', { class: 'songs' }, ...rows.map((row) => row.node)),
    h(
      'footer',
      {},
      h('button', { type: 'button', textContent: 'Cancel upload', onclick: () => dialog.close('') }),
      h('button', { class: 'primary', value: 'upload', textContent: 'Upload' }),
    ),
  )
  dialog.returnValue = ''
  dialog.showModal()
  ;(rows.find((row) => !row.artist.value) || rows[0]).artist.focus()
  return new Promise((resolve) => {
    dialog.addEventListener(
      'close',
      () => {
        const names = (row) => ({ title: row.title.value.trim(), artist: row.artist.value.trim() })
        resolve(dialog.returnValue === 'upload' ? new Map(rows.map((row) => [row.file, names(row)])) : null)
      },
      { once: true },
    )
  })
}

// ------------------------------------------------------------- converting

/** Let the page draw. Timers are slow while the window is hidden. */
const breathe = () =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(0)
  })

function samples(channel, start, count) {
  const out = new Int16Array(count)
  for (let i = 0; i < count; i++) {
    const value = Math.max(-1, Math.min(1, channel[start + i]))
    out[i] = value < 0 ? value * 32768 : value * 32767
  }
  return out
}

/** An MP3 file with the same sound and tags, and these names. */
async function convert(file, names, progress, wanted) {
  const source = await file.arrayBuffer()
  const tags = readTags(source)
  if (tags.duration > MOST_MINUTES * 60) throw Error(`is longer than ${MOST_MINUTES} minutes`)
  if (names?.title) tags.title = names.title
  if (names?.artist) tags.artist = names.artist
  tags.title ||= file.name.replace(/\.m4a$/i, '')
  const head = writeTags(tags)
  let sound
  try {
    sound = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(source)
  } catch {
    throw Error('can’t be read. Apple Lossless and copy-protected files don’t work')
  }
  const channels = Math.min(2, sound.numberOfChannels)
  const encoder = new Mp3Encoder(channels, RATE, KBPS)
  const left = sound.getChannelData(0)
  const right = channels === 2 ? sound.getChannelData(1) : null
  const parts = [head]
  const block = 1152 * 20
  let rested = performance.now()
  for (let at = 0; at < sound.length; at += block) {
    const count = Math.min(block, sound.length - at)
    const bytes = encoder.encodeBuffer(samples(left, at, count), right && samples(right, at, count))
    if (bytes.length) parts.push(new Uint8Array(bytes))
    if (performance.now() - rested > 12) {
      progress(at / sound.length)
      await breathe()
      rested = performance.now()
      if (!wanted()) return null
    }
  }
  const rest = encoder.flush()
  if (rest.length) parts.push(new Uint8Array(rest))
  return new File(parts, mp3Name(file.name), { type: 'audio/mpeg' })
}

/** An MP3 with these names. */
async function named(file, names) {
  if (!names?.title && !names?.artist) return file
  return new File(nameMp3(await file.arrayBuffer(), names), file.name, { type: file.type })
}

mountModule('uploads', () => {
  const leaveArtists = fillArtists()
  let on = true
  /** What was given for files that didn't name their artist. */
  const given = new WeakMap()
  /** One question at a time. */
  let asking = Promise.resolve()
  let delivering = false
  /** The files being converted, or null. More can be added meanwhile. */
  let batch = null
  /** Converted, but the page was left meanwhile. */
  let ready = []

  function deliver() {
    const input = document.querySelector(INPUT)
    if (!input || !ready.length) return
    const data = new DataTransfer()
    for (const file of ready) data.items.add(file)
    ready = []
    input.files = data.files
    delivering = true
    try {
      input.dispatchEvent(new Event('change', { bubbles: true }))
    } finally {
      delivering = false
    }
  }

  async function take(files) {
    batch = files
    const covers = []
    const done = []
    const failed = []
    const add = async (mp3) => {
      done.push(mp3)
      // Deezer drops the cover, so Verse keeps it.
      const cover = await coverIn(mp3).catch(() => null)
      if (!cover) return
      const { title, artist } = readMp3(await mp3.arrayBuffer()) || {}
      covers.push({ cover, artist, title: title || mp3.name.replace(/\.mp3$/i, '') })
    }
    for (const [i, file] of files.entries()) {
      if (!isM4a(file)) {
        await add(await named(file, given.get(file)).catch(() => file))
        continue
      }
      const name = `Converting ${file.name}` + (files.length > 1 ? ` (${i + 1} of ${files.length})` : '')
      say(name + '…')
      try {
        const mp3 = await convert(
          file,
          given.get(file),
          (part) => say(`${name}: ${Math.floor(part * 100)}%`),
          () => on,
        )
        if (mp3) await add(mp3)
      } catch (error) {
        failed.push(`${file.name} ${error.message}.`)
      }
      if (!on) return
    }
    expectCovers(covers)
    batch = null
    ready = done
    deliver()
    if (failed.length)
      say(failed.slice(0, 3).join('\n') + (failed.length > 3 ? `\nAnd ${failed.length - 3} more.` : ''), 12)
    else if (ready.length) say('Ready. Open My MP3s to upload.')
    else if (files.some(isM4a)) say('Converted. Deezer is uploading.', 5)
    sync()
  }

  async function prepare(files) {
    if (!on) return
    const songs = []
    for (const file of files) {
      const names = await missing(file)
      if (names) songs.push([file, names])
    }
    if (!on) return
    if (songs.length) {
      const answers = await ask(songs)
      if (!on || !answers) return
      for (const [file, names] of answers) given.set(file, names)
    }
    if (batch) batch.push(...files)
    else take(files)
  }

  // Before Deezer's own handler, which ignores anything but MP3.
  function picked(event) {
    const input = event.target
    if (delivering || !(input instanceof HTMLInputElement) || !input.matches(INPUT)) return
    const files = [...input.files]
    if (!files.length) return
    event.stopImmediatePropagation()
    input.value = ''
    asking = asking.then(() => prepare(files)).catch((error) => console.warn('Verse', error.message))
  }

  let changed = null
  function restore() {
    if (!changed) return
    changed.text.nodeValue = changed.label
    changed.input.accept = changed.accept
    changed = null
  }

  /** The page comes and goes, so look for it. */
  function sync() {
    const input = document.querySelector(INPUT)
    if (!input) {
      changed = null
      return
    }
    if (changed?.input !== input || !changed.text.isConnected || changed.text.nodeValue !== LABEL) {
      const button = input.nextElementSibling?.querySelector('button')
      const text = button && document.createTreeWalker(button, NodeFilter.SHOW_TEXT).nextNode()
      if (!text) return
      const accept = changed?.input === input ? changed.accept : input.accept
      changed = { input, accept, text, label: text.nodeValue }
      text.nodeValue = LABEL
      input.accept = accept + ',.m4a,audio/mp4,audio/x-m4a'
    }
    if (ready.length && !batch) {
      deliver()
      say('Deezer is uploading.', 5)
    }
  }

  addEventListener('change', picked, true)
  const timer = setInterval(sync, 600)
  sync()
  return () => {
    on = false
    leaveArtists()
    ready = []
    clearInterval(timer)
    removeEventListener('change', picked, true)
    restore()
    if (dialog.open) dialog.close('')
    say('')
  }
})
