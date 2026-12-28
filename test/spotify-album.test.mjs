import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import prototype from '../checks/spotify-album.cjs'

const { collect, parseCount, tracks, visibleRows, album } = prototype
function snapshot(withPlays, origin = 'https://open.spotify.com') {
  const rows = tracks.map((name, i) => [i + 1, name, 'Fleshwater', withPlays ? '1,234,567' : '', '4:13'].join('\n'))
  const main = { innerText: rows.join('\n'), querySelectorAll: () => [], querySelector: () => null }
  return runInNewContext('(' + visibleRows.toString() + ')(album,tracks)', {
    location: { origin, pathname: album },
    window: {},
    document: { querySelector: (s) => (s === 'main' ? main : null) },
    tracks,
    album,
  })
}
test('album prototype counts all nine rows and ignores track numbers and durations', () => {
  const counts = new Map()
  collect(snapshot(false), counts)
  assert.equal(counts.size, 0)
  collect(snapshot(true), counts)
  assert.equal(counts.size, 9)
  assert.equal(counts.get('Foreign'), 1234567)
  assert.equal(parseCount('1:56'), null)
  assert.equal(parseCount('1.234.567'), 1234567)
  assert.equal(parseCount('<1,000'), '<1,000')
})
test('the album detector ignores the sign-in page', () => {
  assert.equal(snapshot(true, 'https://accounts.spotify.com'), null)
})
