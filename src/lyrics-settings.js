// The Lyrics page, and the buttons above the lyrics that import, refetch and remove them.
import { choice, lyricsSettings, range, savedLyricsControls } from '../shared/settings.js'
import { SOURCES, allSources, isSourceOn } from '../shared/sources.js'
import { spotifyTrack } from '../shared/spicy.js'
import { parseTTML } from '../shared/ttml.js'
import { clamp, h } from '../shared/util.js'
import { emit, setSongOffset, songKey, songOffset, track } from './core/app.js'
import { config, saveConfig } from './core/config.js'
import { $, root } from './core/shell.js'
import { FONTS } from './customization.js'
import { clientKey, hasLibraryKey, hasServerKey, removeClientKey, saveClientKey, validKey } from './lookup.js'
import { countSavedLyrics, loadLyrics, resetSavedLyrics, resumeFollowing, showSource } from './lyrics.js'
import { PAGES, note, renderSettings, settingRow } from './settings.js'

const button = (textContent, onclick) => h('button', { type: 'button', textContent, onclick })

/** Each source of lyrics: where it comes in the order, and whether it is used. */
function renderSourceOrder(fields) {
  const order = allSources(config)
  const change = (focus) => {
    saveConfig()
    emit('config', 'sources')
    renderSettings()
    root.querySelector(`#fields [data-source="${focus}"]:enabled`)?.focus()
  }
  for (const [i, kind] of order.entries()) {
    const [label] = SOURCES[kind]
    const move = (by, sign, name) => {
      const node = button(sign, () => {
        const next = order.filter((each) => each !== kind)
        next.splice(i + by, 0, kind)
        config.sources = next.join()
        change(kind + sign)
      })
      node.className = 'plain'
      node.dataset.source = kind + sign
      node.ariaLabel = node.title = `Move ${label} ${name}`
      node.hidden = !order[i + by]
      return node
    }
    const input = h('input', { type: 'checkbox', checked: isSourceOn(config, kind), 'aria-label': 'Use ' + label })
    input.dataset.source = kind
    input.onchange = () => {
      config.sourcesOff = order.filter((each) => (each === kind ? !input.checked : !isSourceOn(config, each))).join()
      change(kind)
    }
    fields.append(settingRow(label, '', move(1, '↓', 'down'), move(-1, '↑', 'up'), input))
  }
}

function renderSources(fields) {
  renderSourceOrder(fields)
  // Only builds without a key of their own ask for one.
  if (!hasServerKey() || clientKey()) {
    if (!hasLibraryKey()) fields.append(clientKeyRow())
    // Their terms ask to say this wherever the SDK is used (docs/PRIVACY.md).
    const privacy = note(
      'With a client key, Verse uses the Spicy Lyrics SDK. Its frame on this page receives your IP address and technical ' +
        'details of your browser and connection, and passes them to Cloudflare Turnstile to check that you’re a person. ',
    )
    const link = {
      href: 'https://developers.spicylyrics.org/privacy/sdk',
      target: '_blank',
      rel: 'noopener noreferrer',
    }
    privacy.append(h('a', { ...link, textContent: 'SDK Privacy Notice' }))
    fields.append(privacy)
  }
  const saved = savedLyricsControls({
    count: countSavedLyrics,
    reset: resetSavedLyrics,
    press: 'Click',
    label: 'Delete all',
  })
  fields.append(settingRow('Saved lyrics', saved.state, saved.button))
}

function clientKeyRow() {
  const key = h('input', {
    type: 'password',
    placeholder: 'sl_pk_…',
    autocomplete: 'off',
    'aria-label': 'Spicy Lyrics client key',
  })
  const state = h('span', { role: 'status', textContent: clientKey() ? 'Saved on this device.' : 'No key saved.' })
  const save = button('Save', () => {
    const value = key.value.trim()
    key.value = ''
    if (!validKey(value)) {
      state.textContent = 'Use a publishable sl_pk_ key. Never enter a secret key.'
      return
    }
    saveClientKey(value)
    loadLyrics()
    renderSettings()
  })
  const remove = button('Remove', () => {
    removeClientKey()
    loadLyrics()
    renderSettings()
  })
  return settingRow('Spicy Lyrics key', state, key, save, ...(clientKey() ? [remove] : []))
}

function renderSongSettings(fields) {
  const id = track.id
  if (!id) {
    fields.append(note('Play a song first.'))
    return
  }

  // Typed in or nudged with the buttons; holding a button repeats it.
  const value = h('input', { type: 'number', min: -10000, max: 10000, step: 10, value: songOffset })
  const setOffset = (ms) => {
    if (track.id !== id) return
    setSongOffset(clamp(Math.round(ms) || 0, -10000, 10000))
    if (Number(value.value) !== songOffset) value.value = songOffset
    reset.hidden = !songOffset
    resumeFollowing()
  }
  value.oninput = () => value.value !== '' && setOffset(Number(value.value))
  value.onchange = () => setOffset(Number(value.value))
  /** One step; held, it goes on, and faster after a while. */
  const nudge = (sign, title) => {
    const node = h('button', {
      type: 'button',
      class: 'plain',
      textContent: sign > 0 ? '+' : '−',
      title,
      ariaLabel: title,
    })
    let timer
    const stop = () => clearTimeout(timer)
    node.onpointerdown = (event) => {
      if (event.button !== 0) return
      const repeat = (delay, count) => {
        setOffset(songOffset + sign * (count > 15 ? 50 : 10))
        timer = setTimeout(() => repeat(70, count + 1), delay)
      }
      repeat(400, 0)
    }
    node.onpointerup = node.onpointerleave = node.onpointercancel = stop
    node.onkeydown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        setOffset(songOffset + sign * 10)
      }
    }
    return node
  }
  const reset = button('Reset', () => setOffset(0))
  reset.className = 'plain'
  reset.hidden = !songOffset
  const controls = h(
    'div',
    { class: 'offset', role: 'group', 'aria-label': 'Song offset' },
    reset,
    nudge(-1, 'Lyrics later'),
    h('span', { class: 'value' }, value, h('small', { textContent: 'ms' })),
    nudge(1, 'Lyrics earlier'),
  )
  fields.append(settingRow('Offset', '', controls))

  const key = songKey('ttml', id)
  if (!localStorage.getItem(key)) {
    const link = localStorage.getItem(songKey('spotify', id))
    const prefer = h('select', { 'aria-label': 'Preferred source' })
    prefer.add(new Option('Default', ''))
    for (const [kind, [label]] of Object.entries(SOURCES)) prefer.add(new Option(label, kind))
    prefer.value = localStorage.getItem(songKey('source', id)) || ''
    prefer.onchange = () => {
      if (prefer.value) localStorage.setItem(songKey('source', id), prefer.value)
      else localStorage.removeItem(songKey('source', id))
      if (track.id === id) loadLyrics()
    }
    // A linked track has the lyrics it has.
    if (!link) fields.append(settingRow('Preferred source', '', prefer))
    fields.append(linkRow(id, link))
    return
  }
  const remove = button('Remove', () => {
    localStorage.removeItem(key)
    loadLyrics()
    renderSettings()
  })
  fields.append(settingRow('Imported lyrics', '', remove))
}

/** The Spotify track to take this song's lyrics from, for when Verse finds the sync of
 *  another version. */
function linkRow(id, link) {
  const input = h('input', {
    type: 'text',
    placeholder: 'open.spotify.com/track/…',
    value: link || '',
    autocomplete: 'off',
    spellcheck: false,
    'aria-label': 'Spotify link',
  })
  const state = h('span', { role: 'status' })
  const keep = (track) => {
    if (track) localStorage.setItem(songKey('spotify', id), track)
    else localStorage.removeItem(songKey('spotify', id))
    loadLyrics()
    renderSettings()
  }
  const save = () => {
    const track = spotifyTrack(input.value)
    if (track) keep(track)
    else state.textContent = 'That is not a link to a Spotify track.'
  }
  input.onkeydown = (event) => event.key === 'Enter' && save()
  const remove = link ? [button('Remove', () => keep(''))] : []
  return settingRow('Spotify link', state, input, button('Save', save), ...remove)
}

/** Import a TTML file as the current song's local lyrics. Resolves to null when
 *  imported, otherwise an error message ('' when there is nothing to do). */
async function importTTML(file) {
  const id = track.id
  if (!file || !id) return ''
  try {
    if (file.size > 2_000_000) throw Error('Choose a file under 2 MB.')
    const rows = parseTTML(await file.text())
    if (id !== track.id) return ''
    localStorage.setItem(songKey('ttml', id), JSON.stringify({ rows, writers: rows.writers }))
    loadLyrics()
    return null
  } catch (error) {
    return error.name === 'QuotaExceededError' ? 'Storage full. Remove a local import first.' : error.message
  }
}

const picker = h('input', { type: 'file', accept: '.ttml,.xml,.dfxp', hidden: true })
root.append(picker)
picker.onchange = async () => {
  const file = picker.files[0]
  picker.value = ''
  const error = await importTTML(file)
  if (!error) return
  const source = $('#fullSource')
  source.textContent = error
  setTimeout(() => source.textContent === error && showSource(), 5000)
}
$('#import').onclick = () => picker.click()
$('#refetch').onclick = () => loadLyrics(true)
$('#remove').onclick = () => {
  localStorage.removeItem(songKey('ttml'))
  loadLyrics(true)
}

const shared = lyricsSettings(FONTS, 'Click')
const timing = shared.indexOf('Timing')
PAGES.Lyrics.items.push(
  ...shared.slice(0, timing),
  choice('Uploader and maker', 'makers', ['Always', 'Taking turns', 'Below the lyrics']),
  ...shared.slice(timing),
  range('Refresh rate', 'fps', 15, 240, 15, ' fps'),
  (fields) =>
    fields.append(
      note(
        'How often words light up. Lower is easier on your computer, higher is smoother, up to what your screen can show.',
      ),
    ),
  'This song',
  renderSongSettings,
  'Source order',
  renderSources,
)
