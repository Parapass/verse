import test from 'node:test'
import assert from 'node:assert/strict'
import identify from '../app/verification.cjs'

test('only the check for Spicy Lyrics gets the real browser name', () => {
  let listener
  let urls
  const webRequest = { onBeforeSendHeaders: (filter, run) => ([urls, listener] = [filter.urls, run]) }
  identify({ webRequest }, 'Chrome')
  assert.deepEqual(
    urls.map((url) => new URL(url.replace('*', '')).hostname),
    ['fhost.sdkcompanion.spicylyrics.org', 'challenges.cloudflare.com'],
  )
  listener({ requestHeaders: { 'User-Agent': 'deezer-desktop', Accept: '*/*' } }, ({ requestHeaders }) =>
    assert.deepEqual(requestHeaders, { 'User-Agent': 'Chrome', Accept: '*/*' }),
  )
})
