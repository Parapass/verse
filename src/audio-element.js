// Deezer's audio element. It is not in the page, but Deezer sets its volume with
// every song and reads its time while it plays. Others only load songs ahead.
//
// A next song of another kind of file, as FLAC after MP3, is loaded in a new element.
// When its turn comes, Deezer empties the old element, and sets the volume of the new
// one at once. That is the one from then on.
const media = HTMLMediaElement.prototype
const volume = Object.getOwnPropertyDescriptor(media, 'volume')
const currentTime = Object.getOwnPropertyDescriptor(media, 'currentTime')
const source = Object.getOwnPropertyDescriptor(media, 'src')
const followers = new Set()
let element = null
/** Deezer's element is being emptied right now. */
let emptied = false

function found(candidate) {
  if (candidate === element || candidate.isConnected || (element && !emptied)) return
  if (!element) Object.defineProperty(media, 'currentTime', currentTime)
  element = candidate
  emptied = false
  for (const run of [...followers]) run(element)
}
Object.defineProperty(media, 'volume', {
  ...volume,
  set(value) {
    volume.set.call(this, value)
    found(this)
  },
})
Object.defineProperty(media, 'src', {
  ...source,
  set(value) {
    source.set.call(this, value)
    if (this !== element) return
    emptied = true
    queueMicrotask(() => (emptied = false))
  },
})
Object.defineProperty(media, 'currentTime', {
  ...currentTime,
  get() {
    if (!this.paused) found(this)
    return currentTime.get.call(this)
  },
})

export const audioElement = () => element
/** Run `run` with the element, now or once it is known, and with each that takes its
 *  place. Returns what stops that. */
export function withAudioElement(run) {
  followers.add(run)
  if (element) run(element)
  return () => followers.delete(run)
}
