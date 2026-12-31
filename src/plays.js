// How long the playing song has been heard, from Deezer's audio element. For whoever
// counts plays (listening.js, broadcast.js).
import { withAudioElement } from './audio-element.js'
import { currentSong, on, track } from './core/app.js'

/** Runs `heard(id, seconds)` for every bit of a song that plays, and `ended()` when the
 *  play is over, also when the same song starts again. Returns what stops it. */
export function watchPlays(heard, ended) {
  let stopped = false
  let position = 0

  function listen({ currentTarget: element }) {
    if (stopped) return
    const { currentTime, duration } = element
    const passed = currentTime - position
    position = currentTime
    // On repeat, the song starts again without being another one.
    if (passed < 0 && currentTime < 5 && currentTime - passed > duration - 5) ended()
    // Anything else is a jump.
    if (element.paused || passed <= 0 || passed > 2) return
    const id = String(currentSong().SNG_ID || '')
    if (!/^-?\d+$/.test(id) || id !== String(track.id)) return
    heard(id, passed)
  }

  const unfollow = withAudioElement((element) => element.addEventListener('timeupdate', listen))
  const off = on('track', ended)
  return () => {
    stopped = true
    unfollow()
    off()
  }
}
