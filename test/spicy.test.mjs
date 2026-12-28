import test from 'node:test'
import assert from 'node:assert/strict'
import spicy from '../app/spicy.cjs'

const KEY = 'sl_sk_example'
const track = { title: 'Song & co', artist: 'Artist', isrc: '', duration: 100 }
const answer = (body, status = 200) => new Response(JSON.stringify({ Body: body }), { status })

test('the server key is only sent to Spicy Lyrics, and not returned', async () => {
  const asked = []
  const fetcher = async (url, options) => {
    asked.push(url)
    assert.equal(options.headers.Authorization, 'Bearer ' + KEY)
    assert.equal(options.redirect, 'error')
    if (url.includes('search')) return answer({ results: [{ id: 'x'.repeat(22), tier: 'exact', duration: 100 }] })
    return answer({ source: 'spicy_lyrics', Content: [{ StartTime: 1, EndTime: 2, Text: 'Hello' }] })
  }
  const data = await spicy.lyrics(track, fetcher, async () => KEY)
  assert.equal(data.rows[0].text, 'Hello')
  assert.ok(!JSON.stringify(data).includes('sl_sk_'))
  assert.equal(asked.length, 2)
  assert.ok(asked.every((url) => url.startsWith('https://api.spicylyrics.org/v1/')))
})
test('without a key nothing is asked; a refused key says so', async () => {
  const none = await spicy.lyrics(
    track,
    () => assert.fail('asked'),
    async () => '',
  )
  assert.equal(none.unkeyed, true)
  const refused = await spicy.lyrics(
    track,
    async () => answer(null, 401),
    async () => KEY,
  )
  assert.deepEqual([refused.failed, refused.message], [true, 'Spicy Lyrics rejected the key.'])
})
test('only plain song data is taken from the page', () => {
  assert.equal(spicy.clean({ id: '1);alert(1', title: 'a', artist: 'b' }), null)
  assert.equal(spicy.clean({ id: 1, title: {}, artist: 'b' }), null)
  assert.equal(spicy.clean(null), null)
  assert.deepEqual(spicy.clean({ id: 1, title: 'a', artist: 'b', extra: 1 }), {
    title: 'a',
    artist: 'b',
    isrc: '',
    duration: 0,
  })
})
