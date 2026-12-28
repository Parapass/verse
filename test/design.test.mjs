// Verse keeps to Deezer's design language: docs/DESIGN.md.
// The sidebar and lyrics page (panel.css) have their own look.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const css = fs.readFileSync(new URL('../src/verse.css', import.meta.url), 'utf8').replace(/\/\*[^]*?\*\//g, '')
/** Every `property: value` outside custom properties, where the tokens are. */
const declarations = [...css.matchAll(/(?<=[{;]\s*)([\w-]+):\s*([^;{}]+)(?=;)/g)]
  .map(([, property, value]) => ({ property, value }))
  .filter(({ property }) => !property.startsWith('--'))
const found = (test) => declarations.filter(test).map(({ property, value }) => `${property}: ${value}`)

test('the stylesheet was read', () => assert.ok(declarations.length > 400))

test('colors come from tokens', () => {
  assert.deepEqual(
    found(({ value }) => /#[0-9a-f]{3,8}\b|\b(rgb|hsl|oklch)a?\(/i.test(value)),
    [],
  )
})

test('corner radii come from tokens', () => {
  assert.deepEqual(
    found(({ property, value }) => /radius/.test(property) && value !== '0' && !/^var\(--radius-\w+\)$/.test(value)),
    [],
  )
})

test('text styles come from tokens', () => {
  assert.deepEqual(
    found(({ property, value }) => property === 'font' && !/^(inherit|var\(--[\w-]+\))$/.test(value)),
    [],
  )
  // Lyrics have the size chosen in the settings, and parts of it.
  assert.deepEqual(
    found(({ property, value }) => property === 'font-size' && !/var\(--size\)|em$/.test(value)),
    [],
  )
})

test('no glass, and no capitals', () => {
  assert.deepEqual(
    found(({ property }) => /backdrop-filter|text-transform/.test(property)),
    [],
  )
})
