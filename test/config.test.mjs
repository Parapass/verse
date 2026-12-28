import test from 'node:test'
import assert from 'node:assert/strict'

/** The settings as Verse starts with these saved ones. */
async function load(saved) {
  const data = { 'verse.cfg': JSON.stringify(saved) }
  globalThis.localStorage = { getItem: (key) => data[key] ?? null, setItem: (key, value) => (data[key] = value) }
  const { config } = await import('../src/core/config.js?' + Math.random())
  return { ...config, saved: JSON.parse(data['verse.cfg']) }
}

test('the lyrics settings that versions 3 and 4 changed go back', async () => {
  for (const [version, font] of [
    [3, 'Deezer'],
    [4, 'Inter'],
  ]) {
    const config = await load({ version, font, blur: 0, glow: false, bg: 'Kawarp', size: 50 })
    assert.deepEqual([config.font, config.blur, config.glow, config.version], ['Inter', 2, true, 2])
    assert.deepEqual([config.bg, config.size, config.saved.version], ['Kawarp', 50, 2])
  }
  assert.equal((await load({ version: 4, blur: 4 })).blur, 4)
})

test('version 2 settings are left alone', async () => {
  const config = await load({ version: 2, font: 'Deezer', blur: 0, glow: false, bg: 'Artwork' })
  assert.deepEqual([config.font, config.blur, config.glow, config.bg], ['Deezer', 0, false, 'Artwork'])
})
