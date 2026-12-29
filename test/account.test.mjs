import test from 'node:test'
import assert from 'node:assert/strict'
import { pagePath } from '../src/core/app.js'
import { accountFacts, pictureUpload, withPicture } from '../src/account.js'

test('account facts: only what Deezer tells, by name', () => {
  const data = {
    OFFER_NAME: 'Deezer Premium',
    USER: {
      INSCRIPTION_DATE: '2019-04-07',
      RECOMMENDATION_COUNTRY: 'GB',
      DEVICES_COUNT: 2,
      OPTIONS: { license_country: 'TR', web_sound_quality: { standard: true, high: true, lossless: false } },
    },
  }
  assert.deepEqual(Object.fromEntries(accountFacts(data)), {
    Plan: 'Deezer Premium',
    'Subscription country': 'Türkiye',
    'Recommendations from': 'United Kingdom',
    'Best quality': '320 kbps',
    Devices: '2',
    'Member since': 'Apr 7, 2019',
  })
  assert.deepEqual(accountFacts({ OFFER_NAME: 'free', USER: { INSCRIPTION_DATE: '0000-00-00' } }), [
    ['Plan', 'Deezer Free'],
  ])
  for (const nothing of [undefined, {}, { USER: { OPTIONS: { license_country: '' } } }])
    assert.deepEqual(accountFacts(nothing), [])
})

test('a new picture goes to Deezer only, and takes the place of the old one', () => {
  const url = new URL(pictureUpload({ USER: { USER_ID: 7 }, SESSION_ID: 'a&b', SETTING_REFERER_UPLOAD: 'FR' }))
  assert.equal(url.origin, 'https://upload.deezer.com')
  assert.deepEqual(
    ['sid', 'id', 'directory', 'type', 'referer'].map((name) => url.searchParams.get(name)),
    ['a&b', '7', 'user', 'picture', 'FR'],
  )
  assert.equal(withPicture('https://x/images/user/aa/500x500.jpg', 'aa', 'bb'), 'https://x/images/user/bb/500x500.jpg')
  assert.equal(withPicture('https://x/images/cover/aa/5.jpg', 'aa', 'bb'), 'https://x/images/cover/aa/5.jpg')
})

test('the page: after the # in the desktop app, the path on the website', () => {
  assert.equal(pagePath({ pathname: '/en/', hash: '#/us/profile/7/followers' }), '/us/profile/7/followers')
  assert.equal(pagePath({ pathname: '/en/search/x', hash: '' }), '/en/search/x')
  assert.equal(pagePath({ pathname: '/en/album/1', hash: '#top' }), '/en/album/1')
})
