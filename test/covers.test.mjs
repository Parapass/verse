import assert from 'node:assert/strict'
import test from 'node:test'
import { isLocal, uploadFor } from '../src/local-songs.js'
import { mp3Cover, writeTags } from '../src/m4a.js'

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0, 0, 7, 0xff, 0xd9])

test('the cover inside an MP3', () => {
  assert.deepEqual(mp3Cover(writeTags({ title: 'Push', cover: JPEG }).buffer), JPEG)
  assert.equal(mp3Cover(writeTags({ title: 'Push' }).buffer), null)
  assert.equal(mp3Cover(new ArrayBuffer(4)), null)
})

test('the cover after a description in UTF-16', () => {
  const type = [...'image/jpeg'].map((c) => c.charCodeAt(0))
  const data = [1, ...type, 0, 3, 0xff, 0xfe, 0x61, 0, 0, 0, ...JPEG]
  const frame = [0x41, 0x50, 0x49, 0x43, 0, 0, 0, data.length, 0, 0, ...data]
  const bytes = Uint8Array.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, frame.length, ...frame])
  assert.deepEqual(mp3Cover(bytes.buffer), JPEG)
})

test('which upload a cover belongs to', () => {
  const songs = [
    { SNG_ID: '12', SNG_TITLE: 'Push', ART_NAME: 'Jane Remover' },
    { SNG_ID: '-1', SNG_TITLE: 'Push', ART_NAME: 'Someone else' },
    { SNG_ID: '-2', SNG_TITLE: ' push', ART_NAME: 'Jane Remover' },
  ]
  const song = { title: 'Push', artist: 'Jane Remover' }
  assert.equal(uploadFor(songs, song, () => false).SNG_ID, '-2')
  assert.equal(
    uploadFor(songs, song, (id) => id === '-2'),
    undefined,
  )
  assert.ok(isLocal('-2'))
  assert.ok(!isLocal('12'))
})
