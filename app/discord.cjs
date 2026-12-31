// The playing song as the user's Discord status, as Spotify's looks: "Listening to", the
// cover, title, artist and a bar with the time. Goes to the Discord app on this computer
// (docs.discord.com/developers/topics/rpc), which shows it to whoever may see the status.
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')

const [HELLO, MESSAGE, CLOSE, PING, PONG] = [0, 1, 2, 3, 4]
const LISTENING = 2
/** What follows "Listening to" below the user's name: status_display_type. */
const LINES = { Deezer: 0, Artist: 1, Song: 2 }
/** Discord takes five changes in 20 seconds. */
const MOST = 5
const WINDOW = 20000
const RECONNECT = 15000
/** More than the time is ever off without a jump in the song. */
const JUMP = 2500

/** Where Discord may listen: also as a Flatpak or Snap. */
function places(platform = process.platform, env = process.env) {
  const numbers = [...Array(10).keys()]
  if (platform === 'win32') return numbers.map((n) => `\\\\?\\pipe\\discord-ipc-${n}`)
  const folders = [env.XDG_RUNTIME_DIR, env.TMPDIR, env.TMP, env.TEMP, '/tmp'].filter(Boolean)
  const inside = ['', 'app/com.discordapp.Discord', 'app/dev.vencord.Vesktop', 'snap.discord']
  return [...new Set(folders)]
    .flatMap((folder) => inside.map((name) => path.join(folder, name)))
    .flatMap((folder) => numbers.map((n) => path.join(folder, 'discord-ipc-' + n)))
}

function frame(kind, data) {
  const text = Buffer.from(JSON.stringify(data))
  const head = Buffer.alloc(8)
  head.writeInt32LE(kind, 0)
  head.writeInt32LE(text.length, 4)
  return Buffer.concat([head, text])
}

/** Splits what comes in into messages for `take(kind, data)`. */
function reader(take) {
  let rest = Buffer.alloc(0)
  return (chunk) => {
    rest = Buffer.concat([rest, chunk])
    while (rest.length >= 8) {
      const length = rest.readInt32LE(4)
      if (length < 0 || length > 1024 * 1024) throw Error('Not Discord')
      if (rest.length < 8 + length) return
      const [kind, text] = [rest.readInt32LE(0), rest.subarray(8, 8 + length).toString()]
      rest = rest.subarray(8 + length)
      take(kind, JSON.parse(text))
    }
  }
}

/** Discord takes 2 to 128 characters. */
const line = (text) => {
  const clean = String(text || '').trim()
  const cut = clean.length > 128 ? clean.slice(0, 127) + '…' : clean
  return cut && cut.padEnd(2, '\u200b')
}

/** The song on Spotify, or a search for it there while its ID isn't known. */
function onSpotify({ spotify, isrc, title, artist }) {
  if (/^[a-zA-Z0-9]{22}$/.test(spotify)) return 'https://open.spotify.com/track/' + spotify
  const code = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc)
  const wanted = code ? 'isrc:' + isrc : `${title} ${artist || ''}`.trim().slice(0, 60)
  return 'https://open.spotify.com/search/' + encodeURIComponent(wanted)
}

/** What Discord gets for a song, or null for one without a name. */
function activity(song, start) {
  if (!line(song?.title)) return null
  // The user's own uploads have negative IDs, and no page on Deezer.
  const page = /^\d+$/.test(song.id) ? 'https://www.deezer.com/track/' + song.id : ''
  const buttons = [
    page && song.button !== false && { label: 'Listen on Deezer', url: page },
    page && song.spotifyButton !== false && { label: 'Listen on Spotify', url: onSpotify(song) },
  ].filter(Boolean)
  const cover = /^https:\/\/[\w.-]+\.dzcdn\.net\//.test(song.art) ? song.art : ''
  const album = line(song.album)
  const artist = line(song.artists || song.artist)
  const shown = Object.hasOwn(LINES, String(song.line)) ? LINES[song.line] : LINES.Artist
  return {
    type: LISTENING,
    status_display_type: shown === LINES.Artist && !artist ? LINES.Deezer : shown,
    details: line(song.title),
    ...(artist && { state: artist }),
    ...(page && { details_url: page }),
    ...(buttons.length && { buttons }),
    ...(cover && { assets: { large_image: cover, ...(album && { large_text: album }) } }),
    ...(song.time !== false && {
      timestamps: { start, ...(song.duration > 0 && { end: start + Math.round(song.duration * 1000) }) },
    }),
  }
}

/** `id` is that of the Discord application whose name follows "Listening to". `changed`
 *  runs when it is connected or not. */
function createDiscord({ id, changed = () => {}, where = places, now = Date.now }) {
  let socket = null
  let ready = false
  let lookAgain = null
  /** What is to be shown, null for nothing, and what Discord was told last. */
  let wanted = null
  let shown = null
  let start = 0
  let sent = []
  let later = null
  let nonce = 0
  /** Whether Discord was looked for, and isn't there or doesn't want this. */
  let missing = false
  const setMissing = (next) => {
    if (missing === next) return
    missing = next
    changed()
  }

  function lost(which) {
    if (socket !== which) return
    socket.destroy()
    socket = null
    shown = null
    if (ready) {
      ready = false
      changed()
    }
    if (wanted) lookAgain ??= setTimeout(connect, RECONNECT)
    lookAgain?.unref?.()
  }

  function connect() {
    lookAgain = null
    if (socket || !wanted) return
    const paths = where().filter((name) => process.platform === 'win32' || fs.existsSync(name))
    const next = () => {
      const name = paths.shift()
      if (!name) {
        socket = null
        setMissing(true)
        lookAgain ??= setTimeout(connect, RECONNECT)
        lookAgain.unref?.()
        return
      }
      const tried = (socket = net.connect(name))
      let open = false
      const read = reader((kind, data) => {
        if (kind === PING) tried.write(frame(PONG, data))
        else if (kind === CLOSE) {
          setMissing(true)
          lost(tried)
        } else if (kind === MESSAGE && data.evt === 'READY') {
          ready = true
          missing = false
          changed()
          update()
        }
      })
      tried.on('connect', () => {
        open = true
        tried.write(frame(HELLO, { v: 1, client_id: id }))
      })
      tried.on('data', (chunk) => {
        try {
          read(chunk)
        } catch {
          lost(tried)
        }
      })
      tried.on('error', () => {})
      tried.on('close', () => {
        if (socket !== tried) return
        if (open) lost(tried)
        else next()
      })
    }
    next()
  }

  function update() {
    const text = JSON.stringify(wanted)
    if (!ready || text === shown || later) return
    sent = sent.filter((at) => now() - at < WINDOW)
    if (sent.length >= MOST) {
      later = setTimeout(
        () => {
          later = null
          update()
        },
        sent[0] + WINDOW - now() + 50,
      )
      later.unref?.()
      return
    }
    sent.push(now())
    shown = text
    const args = { pid: process.pid, activity: wanted }
    socket.write(frame(MESSAGE, { cmd: 'SET_ACTIVITY', args, nonce: String(++nonce) }))
  }

  return {
    /** Show `song`, which is at `position` seconds, or nothing (null), as when paused. */
    show(song, position = 0) {
      const began = Math.round(now() - position * 1000)
      const other = activity(song, 0)
      const same = wanted && other && JSON.stringify(activity(song, start)) === JSON.stringify(wanted)
      if (same && Math.abs(began - start) < JUMP) return
      start = began
      wanted = other && activity(song, start)
      if (wanted && !socket && !lookAgain) connect()
      update()
    },
    get missing() {
      return missing
    },
    stop() {
      wanted = null
      clearTimeout(lookAgain)
      clearTimeout(later)
      lookAgain = later = null
      const old = socket
      socket = null
      // Discord takes the status away once this closes.
      old?.end()
      if (ready) {
        ready = false
        changed()
      }
    },
  }
}

module.exports = { activity, createDiscord, frame, places, reader }
