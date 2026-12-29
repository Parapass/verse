// Deezer's audio element. It is not in the page, but Deezer sets its volume with
// every song and reads its time while it plays. Others only load songs ahead.
const media = HTMLMediaElement.prototype
const volume = Object.getOwnPropertyDescriptor(media, 'volume')
const currentTime = Object.getOwnPropertyDescriptor(media, 'currentTime')
const waiting = []
let element = null

function found(candidate) {
  if (element || candidate.isConnected) return
  element = candidate
  Object.defineProperty(media, 'volume', volume)
  Object.defineProperty(media, 'currentTime', currentTime)
  for (const run of waiting.splice(0)) run(element)
}
Object.defineProperty(media, 'volume', {
  ...volume,
  set(value) {
    volume.set.call(this, value)
    found(this)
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
/** Run `run` with the element, now or once it is known. */
export const withAudioElement = (run) => (element ? run(element) : waiting.push(run))
