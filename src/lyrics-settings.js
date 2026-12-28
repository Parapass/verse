// The Lyrics and This song pages, and importing TTML.
import { lyricsSettings, range, renderSavedLyrics } from '../shared/settings.js'
import { parseTTML } from '../shared/ttml.js'
import { addButton, clamp, h } from '../shared/util.js'
import { setSongOffset, songKey, songOffset, track } from './core/app.js'
import { $, root } from './core/shell.js'
import { FONTS } from './customization.js'
import { clientKey, hasLibraryKey, hasServerKey, removeClientKey, saveClientKey, validKey } from './lookup.js'
import { countSavedLyrics, loadLyrics, resetSavedLyrics, resumeFollowing, showSource } from './lyrics.js'
import { PAGES, note, renderSettings, settingsDialog } from './settings.js'

function renderSpicySettings(fields) {
  fields.append(
    note('Local TTML takes priority, then community syncs on Spicy Lyrics. ' + 'Positive offsets advance lyrics.'),
  )
  if (hasServerKey() && !clientKey()) {
    fields.append(h('h3', { textContent: 'Your server key' }), note('In use from KWallet. It never reaches this page.'))
  } else if (!hasLibraryKey()) {
    fields.append(h('h3', { textContent: 'Spicy Lyrics client key' }))
    const key = h('input', {
      type: 'password',
      placeholder: 'sl_pk_…',
      autocomplete: 'off',
      'aria-label': 'Spicy Lyrics client key',
    })
    const state = note(clientKey() ? 'Client key saved on this device.' : 'No key saved.')
    fields.append(key, state)
    addButton(fields, 'Save client key', () => {
      const value = key.value.trim()
      key.value = ''
      if (!validKey(value)) {
        state.textContent = 'Use a publishable sl_pk_ key. Never enter a secret key.'
        return
      }
      saveClientKey(value)
      state.textContent = 'Client key saved.'
      loadLyrics()
    })
    addButton(fields, 'Remove client key', () => {
      removeClientKey()
      state.textContent = 'Client key removed.'
      loadLyrics()
    })
  }
  addButton(fields, 'Retry Spicy Lyrics', () => {
    loadLyrics(true)
    settingsDialog.close()
  })
  // Their terms ask to say this wherever the SDK is used (docs/PRIVACY.md).
  const privacy = note(
    'With a client key, Verse uses the Spicy Lyrics SDK. Its frame on this page receives your IP address and technical ' +
      'details of your browser and connection, and passes them to Cloudflare Turnstile to check that you’re a person. ',
  )
  const link = { href: 'https://developers.spicylyrics.org/privacy/sdk', target: '_blank', rel: 'noopener noreferrer' }
  privacy.append(h('a', { ...link, textContent: 'SDK Privacy Notice' }))
  fields.append(privacy)
}

function renderSongSettings(fields) {
  const id = track.id
  if (!id) {
    fields.append(note('Play a song first.'))
    return
  }
  fields.append(h('h3', { textContent: track.title + ' · ' + track.artist }))

  // Typed in or nudged with the buttons; holding a button repeats it.
  const value = h('input', { type: 'number', min: -10000, max: 10000, step: 10, value: songOffset })
  const setOffset = (ms) => {
    if (track.id !== id) return
    setSongOffset(clamp(Math.round(ms) || 0, -10000, 10000))
    if (Number(value.value) !== songOffset) value.value = songOffset
    resumeFollowing()
  }
  value.oninput = () => value.value !== '' && setOffset(Number(value.value))
  value.onchange = () => setOffset(Number(value.value))
  const nudge = (step) => {
    const button = h('button', {
      type: 'button',
      textContent: (step > 0 ? '+' : '−') + Math.abs(step),
      title: (step > 0 ? 'Lyrics earlier by ' : 'Lyrics later by ') + Math.abs(step) + ' ms',
    })
    let timer
    const stop = () => clearTimeout(timer)
    button.onpointerdown = (event) => {
      if (event.button !== 0) return
      const repeat = (delay) => {
        setOffset(songOffset + step)
        timer = setTimeout(() => repeat(70), delay)
      }
      repeat(400)
    }
    button.onpointerup = button.onpointerleave = button.onpointercancel = stop
    button.onkeydown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        setOffset(songOffset + step)
      }
    }
    return button
  }
  fields.append(
    h(
      'div',
      { class: 'offset', role: 'group', 'aria-label': 'Song offset' },
      h('span', { textContent: 'Song offset' }),
      nudge(-100),
      nudge(-10),
      h('span', { class: 'value' }, value, h('small', { textContent: 'ms' })),
      nudge(10),
      nudge(100),
    ),
  )
  fields.append(note('Added to the global offset. Positive values advance the lyrics.'))
  addButton(fields, 'Reset song offset', () => setOffset(0))

  const key = songKey('ttml', id)
  const saved = localStorage.getItem(key)
  const status = h('p', { class: 'hint', role: 'status' })
  const picker = h('input', { type: 'file', accept: '.ttml,.xml,.dfxp', hidden: true })
  picker.onchange = async () => {
    const file = picker.files[0]
    picker.value = ''
    const error = await importTTML(file, id)
    if (error === null) settingsDialog.close()
    else status.textContent = error || ''
  }
  // Local lyrics come first, so there is nothing to fetch with them.
  if (!saved) {
    fields.append(h('h3', { textContent: 'Saved lyrics' }))
    addButton(fields, 'Refetch lyrics', () => {
      loadLyrics(true)
      settingsDialog.close()
    })
    fields.append(note('Looks for this song’s lyrics again, instead of using the copy on this device.'))
  }
  fields.append(h('h3', { textContent: 'Local lyrics' }), picker)
  addButton(fields, saved ? 'Replace local TTML' : 'Import local TTML', () => picker.click())
  if (saved) {
    addButton(fields, 'Remove TTML and use Spicy Lyrics', () => {
      localStorage.removeItem(key)
      loadLyrics()
      renderSettings()
    })
  }
  fields.append(status)
}

/** Import a TTML file as track `id`'s local lyrics. Resolves to null when
 *  imported, otherwise an error message ('' when there is nothing to do). */
async function importTTML(file, id = track.id) {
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

// The expanded view's Import TTML button (the current song).
const headerPicker = h('input', { type: 'file', accept: '.ttml,.xml,.dfxp', hidden: true })
root.append(headerPicker)
headerPicker.onchange = async () => {
  const file = headerPicker.files[0]
  headerPicker.value = ''
  const error = await importTTML(file)
  if (!error) return
  const source = $('#fullSource')
  source.textContent = error
  setTimeout(() => source.textContent === error && showSource(), 5000)
}
$('#import').onclick = () => headerPicker.click()

PAGES.Lyrics.items.push(
  ...lyricsSettings(FONTS, 'Click'),
  range('Refresh rate', 'fps', 15, 240, 15, ' fps'),
  (fields) =>
    fields.append(
      note(
        'How often words light up. Lower is easier on your computer, higher is smoother, up to what your screen can show.',
      ),
    ),
  'Spicy Lyrics',
  renderSpicySettings,
  'Saved lyrics',
  (fields) => renderSavedLyrics(fields, { count: countSavedLyrics, reset: resetSavedLyrics, press: 'Click' }),
)
PAGES['This song'].items.push(renderSongSettings)
