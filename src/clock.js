// What time it is in the song: Deezer's coarse position, made smooth, and
// corrected for lossless audio after a seek.
import { clamp } from '../shared/util.js'
import { player, track } from './core/app.js'
import { outputDelay } from './exclusive.js'
import { noteChunk } from './stream-format.js'

// When Deezer seeks into lossless audio it has not downloaded yet, it
// labels the first FLAC frame it gets with the time asked for, not that
// frame's own time, so the audio runs up to a few tenths of a second off
// Deezer's clock until the next seek. FLAC frames carry their position:
// read it from each chunk Deezer appends (FLAC in fragmented MP4) and
// keep the difference, by stretch of Deezer's timeline.
let shifts = [] // { start, end, shift } in Deezer's seconds
const FLAC_SIZES = { 1: 192, 2: 576, 3: 1152, 4: 2304, 5: 4608 }

/** The real start of a chunk's first frame, and the chunk's stamped
 *  start and length, or null if it is not FLAC in MP4. */
function flacChunk(view, timescaleBefore) {
  const find = (start, end, path) => {
    for (let at = start; at + 8 <= end;) {
      const size = view.getUint32(at)
      if (size < 8 || at + size > end) return null
      const type = String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + at + 4, 4))
      if (type === path[0]) return path.length === 1 ? { at, size } : find(at + 8, at + size, path.slice(1))
      at += size
    }
    return null
  }
  const end = view.byteLength
  const mdhd = find(0, end, ['moov', 'trak', 'mdia', 'mdhd'])
  const timescale = mdhd ? view.getUint32(mdhd.at + (view.getUint8(mdhd.at + 8) ? 28 : 20)) : timescaleBefore
  const tfdt = find(0, end, ['moof', 'traf', 'tfdt'])
  const trun = find(0, end, ['moof', 'traf', 'trun'])
  const mdat = find(0, end, ['mdat'])
  if (!timescale || !tfdt || !trun || !mdat || mdat.size < 24) return null
  const base = view.getUint8(tfdt.at + 8) ? Number(view.getBigUint64(tfdt.at + 12)) : view.getUint32(tfdt.at + 12)
  const count = view.getUint32(trun.at + 12)

  // The FLAC frame header: sync code, block size, then the frame (or,
  // with variable block sizes, sample) number in UTF-8-like coding.
  let at = mdat.at + 8
  if (view.getUint8(at) !== 0xff || (view.getUint8(at + 1) & 0xfe) !== 0xf8) return null
  const variable = view.getUint8(at + 1) & 1
  const code = view.getUint8(at + 2) >> 4
  const first = view.getUint8(at + 4)
  let extra = 0
  while (extra < 8 && first & (0x80 >> extra)) extra++
  if (extra === 1 || extra > 7) return null
  let number = extra ? first & (0x7f >> extra) : first
  for (let k = 1; k < extra; k++) number = number * 64 + (view.getUint8(at + 4 + k) & 0x3f)
  at += 4 + Math.max(1, extra)
  const size =
    code === 6
      ? view.getUint8(at) + 1
      : code === 7
        ? view.getUint16(at) + 1
        : code >= 8
          ? 256 << (code - 8)
          : FLAC_SIZES[code]
  if (!size) return null
  return {
    timescale,
    base: base / timescale,
    real: (variable ? number : number * size) / timescale,
    length: (count * size) / timescale,
  }
}

if (!SourceBuffer.prototype.verseAppend) {
  const append = SourceBuffer.prototype.appendBuffer
  SourceBuffer.prototype.verseAppend = append
  SourceBuffer.prototype.appendBuffer = function (data) {
    try {
      noteChunk(
        this.verseSource,
        this.verseMime || '',
        ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data),
      )
      if (/flac/i.test(this.verseMime || '')) {
        const view = ArrayBuffer.isView(data)
          ? new DataView(data.buffer, data.byteOffset, data.byteLength)
          : new DataView(data)
        const chunk = flacChunk(view, this.verseTimescale)
        if (chunk) {
          this.verseTimescale = chunk.timescale
          const start = this.timestampOffset + chunk.base
          const end = start + chunk.length
          const shift = chunk.real - start
          // New audio replaces what was buffered from its start on.
          // Chunks overlap by a frame, so earlier stretches are cut short.
          shifts = shifts.filter((other) => other.start < start || other.start >= end)
          for (const other of shifts) if (other.start < start) other.end = Math.min(other.end, start)
          if (Math.abs(shift) < 3) shifts.push({ start, end, shift })
        }
      }
    } catch {}
    return append.call(this, data)
  }
  const addSourceBuffer = MediaSource.prototype.addSourceBuffer
  MediaSource.prototype.addSourceBuffer = function (mime) {
    const buffer = addSourceBuffer.call(this, mime)
    buffer.verseMime = mime
    buffer.verseSource = this
    return buffer
  }
}

/** How far the audio at Deezer's `position` really is from it. */
export function shiftAt(position) {
  const found = shifts.find((other) => position >= other.start && position < other.end + 0.1)
  return found ? found.shift : 0
}

// -------------------------------------------------------- playback clock

// Deezer reports the position in coarse steps. Advance smoothly between
// samples, correct small drift gradually, and snap on seeks, pauses and
// track changes. Stop predicting during stalls.
let clock = null
/** Start over at the next reading, without catching up. */
export const resetClock = () => (clock = null)
export function playbackTime(now) {
  const position = Number(player()?.getPosition?.() || 0)
  const sample = Math.max(0, position + shiftAt(position) - outputDelay())
  const playing = !!player()?.isPlaying?.()
  if (!clock || clock.id !== track.id || !playing || !clock.playing || now - clock.frame > 500) {
    clock = { id: track.id, sample, playing, frame: now, time: sample, rate: 1 }
    return sample
  }
  clock.time += Math.max(0, now - clock.frame) * 0.001 * clock.rate
  clock.frame = now
  if (sample !== clock.sample) {
    const drift = sample - clock.time
    if (sample < clock.sample || Math.abs(drift) > 0.32) {
      clock.time = sample
      clock.rate = 1
    } else {
      clock.rate = 1 + clamp(drift * 0.85, -0.12, 0.12)
    }
    clock.sample = sample
  }
  clock.time = Math.min(clock.time, clock.sample + 0.55)
  return clock.time
}
