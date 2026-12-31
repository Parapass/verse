import test from 'node:test'
import assert from 'node:assert/strict'
import { countsAsPlayed, songToScrobble } from '../src/scrobble-rules.js'

test('scrobbling: a play counts at the chosen part of the song', () => {
  const half = { scrobbleAt: 50, scrobbleLong: true }
  assert.deepEqual([countsAsPlayed(99, 200, half), countsAsPlayed(100, 200, half)], [false, true])
  assert.equal(countsAsPlayed(240, 3600, half), true)
  assert.equal(countsAsPlayed(30, 30, half), false, 'Last.fm takes no song this short')
  assert.equal(countsAsPlayed(30, 0, half), false)
  const most = { scrobbleAt: 90, scrobbleLong: false }
  assert.deepEqual([countsAsPlayed(179, 200, most), countsAsPlayed(180, 200, most)], [false, true])
  assert.equal(countsAsPlayed(240, 3600, most), false)
})

test('scrobbling: artists, guests in titles and own uploads are the user’s choice', () => {
  const song = { id: '1', title: 'Song (feat. Guest) (Remix)', artist: 'Main', artists: 'Main, Guest' }
  const usual = { scrobbleMain: true, scrobbleFeat: true, scrobbleUploads: true }
  assert.deepEqual(songToScrobble(song, usual), song)
  assert.equal(songToScrobble(song, { ...usual, scrobbleMain: false }).artist, 'Main, Guest')
  const titled = (title) => songToScrobble({ ...song, title }, { ...usual, scrobbleFeat: false }).title
  assert.equal(titled(song.title), 'Song (Remix)')
  assert.equal(titled('Song [ft. Guest]'), 'Song')
  assert.equal(titled('Feat of Strength (Live)'), 'Feat of Strength (Live)')
  assert.equal(titled('(feat. Guest)'), '(feat. Guest)', 'never without a title')
  assert.equal(songToScrobble({ ...song, id: '-1' }, { ...usual, scrobbleUploads: false }), null)
  assert.ok(songToScrobble({ ...song, id: '-1' }, usual))
})
