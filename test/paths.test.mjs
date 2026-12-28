import { test } from 'node:test'
import assert from 'node:assert/strict'
import paths from '../app/paths.cjs'

test('Windows per-user installation', () => {
  assert.equal(
    paths.candidates('win32', 'C:/Users/Test', { LOCALAPPDATA: 'D:/Local' })[0],
    'D:\\Local\\Programs\\deezer-desktop\\resources\\app.asar',
  )
})

test('macOS system and user applications', () => {
  const list = paths.candidates('darwin', '/Users/Test', {})
  assert(list.includes('/Applications/Deezer.app/Contents/Resources/app.asar'))
  assert(list.includes('/Users/Test/Applications/Deezer.app/Contents/Resources/app.asar'))
})

test('Linux locations and archive metadata', () => {
  assert(paths.candidates('linux', '/home/test', {}).includes('/usr/share/deezer/app.asar'))
  assert(paths.compatible({ name: 'deezer-desktop', main: 'build/main.js' }))
  assert(!paths.compatible({ name: 'another-app', main: 'build/main.js' }))
  assert(!paths.compatible({ name: 'deezer', main: '../main.js' }))
})
