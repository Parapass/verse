// Scrobbling and the Discord status (modules `scrobble` and `discord`). This says what is
// heard; app/broadcast.cjs asks for it, and sends it.
import { h } from '../shared/util.js'
import { player, track } from './core/app.js'
import { config } from './core/config.js'
import { SHARING } from './core/module-flags.js'
import { enabled, mountModule } from './core/modules.js'
import { watchPlays } from './plays.js'
import { PAGES, addModuleSwitch, note, renderSettings, settingControl, settingRow, settingsDialog } from './settings.js'

/** As Last.fm has it: a song counts after half of it or four minutes, from 30 seconds on. */
const SHORTEST = 30
const ENOUGH = 240

let events = []
let state = null
let sharing = false
const tell = (event) => (events = [...events, event].slice(-100))

const songNow = () => {
  const { id, title, artist, artists, album, art, duration } = track
  return { id: String(id), title, artist, artists, album, art, duration: Number(duration) || 0 }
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
    song: enabled.discord && track.id && player()?.isPlaying?.() ? { ...songNow(), line: config.discordLine } : null,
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
        tell({ type: 'playing', song: songNow() })
      }
      play.seconds += seconds
      const length = Number(track.duration) || 0
      if (play.counted || length <= SHORTEST || play.seconds < Math.min(length / 2, ENOUGH)) return
      play.counted = true
      tell({ type: 'played', song: songNow(), at: play.start })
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

function renderScrobbling(fields) {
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
function renderDiscord(fields) {
  const options = ['Artist', 'Song', 'Deezer']
  fields.append(settingControl({ key: 'discordLine', type: 'choice', label: '“Listening to…” shows', options }))
  if (state) {
    const { available, connected } = state.discord
    fields.append(
      note(!available ? 'Not in this build of Verse.' : connected ? 'Connected to Discord.' : 'Waiting for Discord.'),
    )
  }
}

const renderers = { scrobble: renderScrobbling, discord: renderDiscord }
for (const [id, [label, description]] of Object.entries(SHARING)) {
  PAGES.Sharing.items.push((fields) => {
    addModuleSwitch(fields, id, label, description)
    if (enabled[id]) renderers[id](fields)
  })
}
