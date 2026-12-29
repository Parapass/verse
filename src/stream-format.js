// What the playing song is encoded in, as its own data says. clock.js, which sees
// every chunk Deezer plays, passes them on.
import { audioElement } from './audio-element.js'

/** Bit depth and sample rate from a FLAC header in MP4, or null. */
export function flacHeader(bytes) {
  const end = Math.min(bytes.length - 26, 4096)
  for (let at = 0; at < end; at++) {
    if (bytes[at] !== 0x64 || bytes[at + 1] !== 0x66 || bytes[at + 2] !== 0x4c || bytes[at + 3] !== 0x61) continue // dfLa
    // Then version and flags, the block's own header, and STREAMINFO: 10 bytes of
    // block and frame sizes, 20 bits of rate, 3 of channels, 5 of bit depth.
    const info = at + 12 + 10
    const rate = (bytes[info] << 12) | (bytes[info + 1] << 4) | (bytes[info + 2] >> 4)
    const bits = (((bytes[info + 2] & 1) << 4) | (bytes[info + 3] >> 4)) + 1
    return rate ? { codec: 'FLAC', bits, rate } : null
  }
  return null
}

/** { codec: 'FLAC', bits: 24, rate: 96000 } → "FLAC, 24-bit / 96 kHz" */
export const formatLabel = ({ codec, bits, rate }) =>
  bits ? `${codec}, ${bits}-bit / ${Number((rate / 1000).toFixed(1))} kHz` : codec

const formats = new WeakMap() // by MediaSource
const addresses = new Map()
const listeners = []

const createObjectURL = URL.createObjectURL
URL.createObjectURL = function (object) {
  const url = createObjectURL.call(URL, object)
  if (object instanceof MediaSource) {
    addresses.set(url, new WeakRef(object))
    if (addresses.size > 20) addresses.delete(addresses.keys().next().value)
  }
  return url
}

/** A chunk (Uint8Array) of `mime` goes to `source`. */
export function noteChunk(source, mime, bytes) {
  const known = formats.get(source)
  const format = /flac/i.test(mime) ? flacHeader(bytes) : !known && /mp3|mpeg/i.test(mime) ? { codec: 'MP3' } : null
  if (!format) return
  formats.set(source, format)
  for (const listener of listeners) listener()
}

/** The format of the song playing, or undefined. */
export function currentFormat() {
  const element = audioElement()
  return element && formats.get(element.srcObject || addresses.get(element.src)?.deref())
}
export const onFormat = (listener) => listeners.push(listener)
