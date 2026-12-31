// Scrobbling and the Discord status (modules `scrobble` and `discord`). This says what is
// heard; app/broadcast.cjs asks for it, and sends it.
import { choice, range, toggle } from '../shared/settings.js'
import { h } from '../shared/util.js'
import { player, track } from './core/app.js'
import { config } from './core/config.js'
import { SHARING } from './core/module-flags.js'
import { enabled, mountModule } from './core/modules.js'
import { watchPlays } from './plays.js'
import { countsAsPlayed, songToScrobble } from './scrobble-rules.js'
import { PAGES, addModuleSwitch, note, renderSettings, settingControl, settingRow, settingsDialog } from './settings.js'

let events = []
let state = null
let sharing = false
const tell = (event) => (events = [...events, event].slice(-100))

const songNow = () => {
  const { id, title, artist, artists, album, art, duration } = track
  return { id: String(id), title, artist, artists, album, art, duration: Number(duration) || 0 }
}

/** What Discord shows, or null for nothing, as when paused. */
function shownSong() {
  if (!enabled.discord || !track.id || !player()?.isPlaying?.()) return null
  return { ...songNow(), line: config.discordLine, time: config.discordTime, button: config.discordButton }
}

window.verseBroadcast = () => {
  // Once more after the last is turned off, so that Discord hears of it.
  if (!enabled.scrobble && !enabled.discord && !events.length && !sharing) return null
  sharing = enabled.discord
  const sent = events
  events = []
  return {
    scrobble: enabled.scrobble,
    share: enabled.discord,
    song: shownSong(),
    position: Number(player()?.getPosition?.()) || 0,
    events: sent,
  }
}

window.verseBroadcastState = (next) => {
  state = next
  // Only where it shows, as whoever types on another page would lose their place.
  if (!settingsDialog.open || !settingsDialog.querySelector('[data-module="scrobble"]')) return
  const focused = settingsDialog.getRootNode().activeElement?.dataset.service
  renderSettings()
  if (focused) settingsDialog.querySelector(`[data-service="${focused}"]`)?.focus({ preventScroll: true })
}

mountModule('scrobble', () => {
  /** The play going on: { id, start, seconds, counted }. */
  let play = null
  return watchPlays(
    (id, seconds) => {
      if (play?.id !== id) {
        play = { id, start: Date.now(), seconds: 0, counted: false }
        const song = config.scrobbleNow && songToScrobble(songNow(), config)
        if (song) tell({ type: 'playing', song })
      }
      play.seconds += seconds
      if (play.counted || !countsAsPlayed(play.seconds, Number(track.duration), config)) return
      play.counted = true
      const song = songToScrobble(songNow(), config)
      if (song) tell({ type: 'played', song, at: play.start })
    },
    () => (play = null),
  )
})

// ------------------------------------------------------------ the settings

function about({ available, account, waiting, connecting, problem }) {
  if (!available) return 'Not in this build of Verse.'
  if (connecting) return 'Allow Verse in your browser…'
  if (problem) return problem
  if (!account) return 'Not connected.'
  const plays = waiting === 1 ? '1 play' : waiting + ' plays'
  return `Connected as ${account}.` + (waiting ? ` ${plays} to send.` : '')
}

function renderAccounts(fields) {
  for (const service of state?.services || []) {
    const { id, available, account, connecting } = service
    const type = account || connecting ? 'disconnect' : 'connect'
    const label = account ? 'Disconnect' : connecting ? 'Cancel' : 'Connect'
    const onclick = ({ currentTarget }) => {
      currentTarget.disabled = true
      tell({ type, service: id })
    }
    const button = h('button', {
      type: 'button',
      textContent: label,
      onclick,
      'aria-label': `${label} ${service.name}`,
    })
    button.dataset.service = id
    const status = h('span', { role: 'status', textContent: about(service) })
    fields.append(settingRow(service.name, status, ...(available ? [button] : [])))
  }
}

/** Only what keeps the status from showing. */
function renderDiscordState(fields) {
  if (!state) return
  const { available, connected } = state.discord
  if (!available) fields.append(note('Not in this build of Verse.'))
  else if (!connected) fields.append(note('Discord isn’t open, or is still connecting.'))
}

const SETTINGS = {
  scrobble: [
    renderAccounts,
    range('Scrobble after', 'scrobbleAt', 50, 95, 5, '% of the song'),
    toggle('Scrobble long songs after 4 minutes', 'scrobbleLong'),
    toggle('Main artist only', 'scrobbleMain'),
    toggle('Keep “(feat. …)” in titles', 'scrobbleFeat'),
    toggle('Scrobble my own uploads', 'scrobbleUploads'),
    toggle('Send “now playing”', 'scrobbleNow'),
  ],
  discord: [
    renderDiscordState,
    choice('“Listening to…” shows', 'discordLine', ['Artist', 'Song', 'Deezer']),
    toggle('Song progress', 'discordTime'),
    toggle('“Play on Deezer” button', 'discordButton'),
  ],
}
for (const [heading, id] of [
  ['Scrobbling', 'scrobble'],
  ['Discord', 'discord'],
]) {
  PAGES.Sharing.items.push(heading, (fields) => {
    addModuleSwitch(fields, id, SHARING[id])
    if (!enabled[id]) return
    for (const item of SETTINGS[id]) {
      if (typeof item === 'function') item(fields)
      else fields.append(settingControl(item))
    }
  })
}
