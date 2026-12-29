import test from 'node:test'
import assert from 'node:assert/strict'

class Media {
  get volume() {
    return 1
  }
  set volume(_value) {}
  get currentTime() {
    return 0
  }
}
globalThis.HTMLMediaElement = Media
globalThis.MediaSource = class {}
const { currentFormat, flacHeader, formatLabel, noteChunk } = await import('../src/stream-format.js')

/** An MP4 header with FLAC's STREAMINFO in it. */
function header(rate, bits) {
  const info = Buffer.alloc(34)
  info.writeUInt32BE(((rate << 12) | (1 << 9) | ((bits - 1) << 4)) >>> 0, 10)
  return Buffer.concat([Buffer.from('....moov....dfLa'), Buffer.from([0, 0, 0, 0, 0x80, 0, 0, 34]), info])
}

test('format: bit depth and rate as the FLAC header says', () => {
  for (const [rate, bits] of [
    [44100, 16],
    [96000, 24],
    [192000, 24],
  ])
    assert.deepEqual(flacHeader(header(rate, bits)), { codec: 'FLAC', bits, rate })
  assert.equal(flacHeader(Buffer.from('nothing like it, only music data in here, long enough')), null)
})

test('format: as shown', () => {
  assert.equal(formatLabel({ codec: 'FLAC', bits: 16, rate: 44100 }), 'FLAC, 16-bit / 44.1 kHz')
  assert.equal(formatLabel({ codec: 'FLAC', bits: 24, rate: 192000 }), 'FLAC, 24-bit / 192 kHz')
  assert.equal(formatLabel({ codec: 'MP3' }), 'MP3')
})

test('format: of the song that plays, not one loaded ahead', () => {
  const [playing, next] = [new globalThis.MediaSource(), new globalThis.MediaSource()]
  const element = new Media()
  element.srcObject = playing
  element.volume = 1
  noteChunk(playing, 'audio/mp4; codecs="flac"', header(96000, 24))
  noteChunk(next, 'audio/mp4; codecs="mp3"', Buffer.alloc(50))
  assert.equal(formatLabel(currentFormat()), 'FLAC, 24-bit / 96 kHz')
  element.srcObject = next
  assert.equal(formatLabel(currentFormat()), 'MP3')
})
