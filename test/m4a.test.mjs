import test from 'node:test'
import assert from 'node:assert/strict'
import { guessNames, mp3Name, nameMp3, readMp3, readTags, writeTags } from '../src/m4a.js'

const bytes = (text) => [...text].map((c) => c.charCodeAt(0))
const u32 = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const atom = (name, ...parts) => {
  const body = parts.flat()
  return [...u32(body.length + 8), ...bytes(name), ...body]
}
const data = (body) => atom('data', u32(1), u32(0), body)
const file = (...list) =>
  new Uint8Array([
    ...atom('ftyp', bytes('M4A ')),
    ...atom(
      'moov',
      atom('mvhd', u32(0), u32(0), u32(0), u32(1000), u32(90500)),
      atom('udta', atom('meta', u32(0), atom('hdlr', u32(0)), atom('ilst', ...list))),
    ),
  ]).buffer

test('reads the tags and length of an M4A file', () => {
  const tags = readTags(
    file(
      atom('\xa9nam', data([...new TextEncoder().encode('Café')])),
      atom('\xa9ART', data(bytes('Artist'))),
      atom('trkn', data([0, 0, 0, 7, 0, 12, 0, 0])),
      atom('covr', data([0x89, 1, 2])),
    ),
  )
  assert.equal(tags.title, 'Café')
  assert.equal(tags.artist, 'Artist')
  assert.equal(tags.track, 7)
  assert.equal(tags.duration, 90.5)
  assert.deepEqual([...tags.cover], [0x89, 1, 2])
})

test('a broken file has no tags', () => {
  assert.deepEqual(readTags(new ArrayBuffer(0)), {})
  assert.deepEqual(readTags(new Uint8Array([255, 255, 255, 255, ...bytes('moov')]).buffer), {})
  assert.deepEqual(readTags(file().slice(0, 40)), {})
})

test('writes an ID3v2.3 tag of the size it states', () => {
  const out = writeTags({ title: 'Ω', year: '2024-05-01', cover: new Uint8Array(300) })
  assert.equal(String.fromCharCode(...out.slice(0, 3)), 'ID3')
  assert.equal((out[6] << 21) | (out[7] << 14) | (out[8] << 7) | out[9], out.length - 10)
  assert.deepEqual([...out.slice(10, 25)], [...bytes('TIT2'), 0, 0, 0, 5, 0, 0, 1, 0xff, 0xfe, 0xa9, 0x03])
})

test('names that would break the address of an upload', () => {
  assert.equal(mp3Name('a #1 & 100%.M4A'), 'a 1  100.mp3')
  assert.equal(mp3Name('#.m4a'), 'song.mp3')
})

const joined = async (parts) => new Blob(parts).arrayBuffer()
const sound = bytes('SOUND')

test('an MP3 without tags gets a title and artist', async () => {
  const source = new Uint8Array(sound).buffer
  assert.deepEqual(readMp3(source), { title: '', artist: '' })
  const out = await joined(nameMp3(source, { title: 'Ω', artist: 'Me' }))
  assert.deepEqual(readMp3(out), { title: 'Ω', artist: 'Me' })
  assert.deepEqual([...new Uint8Array(out).slice(-5)], sound)
})
test('the other tags of an MP3 stay, in both versions', async () => {
  for (const version of [3, 4]) {
    const size = version === 4 ? [0, 0, 1, 72] : [0, 0, 0, 200]
    const frames = [
      ...bytes('TSSE'),
      ...size,
      0,
      0,
      ...Array(200).fill(65),
      ...bytes('TIT2'),
      0,
      0,
      0,
      4,
      0,
      0,
      0,
      ...bytes('Old'),
    ]
    // With padding, as most have.
    const body = [...frames, ...Array(20).fill(0)]
    const source = new Uint8Array([
      ...bytes('ID3'),
      version,
      0,
      0,
      0,
      0,
      body.length >> 7,
      body.length & 127,
      ...body,
      ...sound,
    ])
    assert.deepEqual(readMp3(source.buffer), { title: 'Old', artist: '' })
    const artist = 'x'.repeat(100)
    const out = await joined(nameMp3(source.buffer, { title: 'New', artist }))
    assert.deepEqual(readMp3(out), { title: 'New', artist })
    const text = Buffer.from(out).toString('latin1')
    assert.ok(text.includes('A'.repeat(200)) && text.endsWith('SOUND') && !text.includes('Old'))
  }
})
test('reads the older MP3 tag, and leaves alone what it does not know', () => {
  const old = new Uint8Array(130)
  old.set(bytes('TAGSong'), 2)
  old.set(bytes('Someone'), 35)
  assert.deepEqual(readMp3(old.buffer), { title: 'Song', artist: 'Someone' })
  assert.equal(readMp3(new Uint8Array([...bytes('ID3'), 2, 0, 0, 0, 0, 0, 0]).buffer), null)
})
test('suggests names from the file name', () => {
  assert.deepEqual(guessNames('Push [2459436294].m4a'), { title: 'Push', artist: '' })
  assert.deepEqual(guessNames('Jane Remover - Push.mp3'), { title: 'Push', artist: 'Jane Remover' })
  assert.deepEqual(guessNames('Song [Live].m4a'), { title: 'Song [Live]', artist: '' })
})
