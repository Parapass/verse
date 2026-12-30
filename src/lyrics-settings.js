// The Lyrics page, and the buttons above the lyrics that import and refetch them.
import { lyricsSettings, range, savedLyricsControls } from '../shared/settings.js'
import { parseTTML } from '../shared/ttml.js'
import { clamp, h } from '../shared/util.js'
import { setSongOffset, songKey, songOffset, track } from './core/app.js'
import { $, root } from './core/shell.js'
import { FONTS } from './customization.js'
import { clientKey, hasLibraryKey, hasServerKey, removeClientKey, saveClientKey, validKey } from './lookup.js'
import { countSavedLyrics, loadLyrics, resetSavedLyrics, resumeFollowing, showSource } from './lyrics.js'
import { PAGES, note, renderSettings, settingRow } from './settings.js'

const button = (textContent, onclick) => h('button', { type: 'button', textContent, onclick })

function renderSources(fields) {
  if (hasServerKey() && !clientKey()) {
    fields.append(settingRow('Spicy Lyrics key', 'Your server key, from KWallet. It never reaches this page.'))
  } else {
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
  const about = h('span', {}, saved.state, ' Deleted ones come back when you play the song. Imported lyrics stay.')
  fields.append(settingRow('Saved lyrics', about, saved.button))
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
  fields.append(note(track.title + ' · ' + track.artist))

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
  const reset = button('Reset', () => setOffset(0))
  reset.hidden = !songOffset
  const controls = h(
    'div',
    { class: 'offset', role: 'group', 'aria-label': 'Song offset' },
    reset,
    nudge(-100),
    nudge(-10),
    h('span', { class: 'value' }, value, h('small', { textContent: 'ms' })),
    nudge(10),
    nudge(100),
  )
  fields.append(settingRow('Song offset', 'Higher shows the lyrics earlier.', controls))

  const key = songKey('ttml', id)
  if (!localStorage.getItem(key)) return
  const remove = button('Remove', () => {
    localStorage.removeItem(key)
    loadLyrics()
    renderSettings()
  })
  fields.append(settingRow('Imported lyrics', 'This song uses a TTML file of yours.', remove))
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

PAGES.Lyrics.items.push(
  ...lyricsSettings(FONTS, 'Click'),
  range('Refresh rate', 'fps', 15, 240, 15, ' fps'),
  (fields) =>
    fields.append(
      note(
        'How often words light up. Lower is easier on your computer, higher is smoother, up to what your screen can show.',
      ),
    ),
  'This song',
  renderSongSettings,
  'Sources',
  renderSources,
)
