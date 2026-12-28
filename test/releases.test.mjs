import test from 'node:test'
import assert from 'node:assert/strict'
import { dayBeforeMonth, findVersions, versionDates, writeDate } from '../src/release-dates.js'

/** Albums as [title, shown date, physical, digital] → the titles that move. */
function moved(...albums) {
  const list = albums.map(([title, date], i) => ({ id: String(i), title, date }))
  const dates = new Map(albums.map(([, , ...own], i) => [String(i), own]))
  const changed = versionDates(findVersions(list), dates)
  return Object.fromEntries([...changed].map(([id, date]) => [albums[id][0], date]))
}

test('a deluxe goes to the day it came out, and the original stays', () => {
  assert.deepEqual(
    moved(
      ['evermore', '2020-12-11', '2020-12-11', '2020-12-11'],
      ['evermore (deluxe version)', '2020-12-11', '2021-01-07', '2021-01-07'],
    ),
    { 'evermore (deluxe version)': '2021-01-07' },
  )
})

test('versions are found without brackets, or a word such as deluxe', () => {
  assert.deepEqual(
    moved(
      ['Fearless', '2008-11-11', '2008-01-01', '2008-11-11'],
      ['Fearless Platinum Edition', '2008-11-11', '2009-10-26', '2009-10-26'],
      ['HABIBTI', '2026-05-15', '2026-05-15', '2026-05-15'],
      ['HABIBTI (FOMO)', '2026-05-15', '2026-10-02', '2026-10-02'],
    ),
    { 'Fearless Platinum Edition': '2009-10-26', 'HABIBTI (FOMO)': '2026-10-02' },
  )
})

test('an old album stays, though Deezer received it much later', () => {
  assert.deepEqual(
    moved(
      ['Abbey Road (Remastered 2009)', '1969-09-26', '2015-12-24', '2015-12-24'],
      ['Abbey Road (Super Deluxe Edition)', '1969-09-26', '1969-09-26', '2019-09-27'],
      ['Revolver (Remastered 2009)', '1966-08-05', '2015-12-24', '2015-12-24'],
    ),
    { 'Abbey Road (Super Deluxe Edition)': '2019-09-27' },
  )
})

test('a deluxe has its own digital date, not the original one', () => {
  assert.deepEqual(
    moved(
      ['1989', '2014-01-01', '2014-10-27', '2014-10-27'],
      ['1989 (Deluxe Edition)', '2014-01-01', '2014-10-27', '2014-10-27'],
      ['good kid', '2012-10-22', '2013-04-02', '2013-04-02'],
      ['good kid (Deluxe)', '2012-10-22', '2013-01-01', '2013-03-19'],
      ['Red', '2012-10-22', '2012-10-22', '2012-10-22'],
      ['Red (Deluxe)', '2012-10-22', '2012-10-22', '2012-10-22'],
    ),
    { '1989 (Deluxe Edition)': '2014-10-27', 'good kid (Deluxe)': '2013-03-19' },
  )
})

test('a deluxe whose original date is not that of the album', () => {
  assert.deepEqual(
    moved(
      ['Frailty (Deluxe)', '2022-06-27', '2026-11-12', '2026-11-12'],
      ['Frailty', '2021-11-12', '2021-11-12', '2021-11-12'],
    ),
    { 'Frailty (Deluxe)': '2026-11-12' },
  )
})

test('albums of the same name from other years are not versions', () => {
  assert.deepEqual(
    moved(
      ['Weezer', '1994-05-10', '1994-05-10', '1994-05-10'],
      ['Weezer (Green Album)', '2001-05-15', '2001-05-15', '2010-01-01'],
      ['Love', '2006-11-17', '2006-11-17', '2006-11-17'],
      ['Lovely Day', '2006-11-17', '2006-11-17', '2016-01-01'],
    ),
    {},
  )
})

test('without dates nothing moves', () => {
  const groups = findVersions([
    { id: '1', title: 'A', date: '2020-01-01' },
    { id: '2', title: 'A (Deluxe)', date: '2020-01-01' },
    { id: '3', title: 'B', date: '' },
  ])
  assert.equal(groups.length, 1)
  assert.equal(versionDates(groups, new Map()).size, 0)
})

test('a date is written the way Deezer wrote the other one', () => {
  const date = '2026-11-12'
  assert.equal(writeDate('06/27/2022', date, false), '11/12/2026')
  assert.equal(writeDate('27/06/2022', date, true), '12/11/2026')
  assert.equal(writeDate('27.6.2022', '2026-01-02', true), '2.1.2026')
  assert.equal(writeDate('2022-06-27', date, true), '2026-11-12')
  assert.equal(writeDate('2022. 06. 27.', date), '2026. 11. 12.')
  for (const text of ['Released on', '1 h 16 minutes', '18 tracks', '1999', '7/11/21', ' '])
    assert.equal(writeDate(text, date), '')
  assert.deepEqual(['06/27/2022', '27/06/2022', '04/04/2025', '2022-06-27'].map(dayBeforeMonth), [
    false,
    true,
    undefined,
    undefined,
  ])
})
