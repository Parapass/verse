import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runInNewContext } from 'node:vm'
import mods from '../app/mods.cjs'

function folder(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'verse mods '))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text)
  return root
}
/** What the page is told when the scripts run in it. */
function load(root) {
  const loaded = []
  const failed = []
  const window = {
    verseLoadMod: (info, run) => loaded.push({ ...info, run }),
    verseModFailed: (file, reason) => failed.push([file, reason]),
  }
  const context = { window, ran: [] }
  for (const { script } of mods.scripts(root)) runInNewContext(script, context)
  return { loaded, failed, ran: context.ran }
}

test('a mod is handed over with its name, without running', (t) => {
  const root = folder(t, {
    'hello.js': '// @name  Hello there \n// @description Says "hi"\nran.push(verse) // end',
    'notes.txt': 'x',
    '.hidden.js': 'x',
  })
  const { loaded, ran } = load(root)
  assert.deepEqual(
    loaded.map(({ run, ...info }) => info),
    [{ file: 'hello.js', name: 'Hello there', description: 'Says "hi"' }],
  )
  assert.deepEqual(ran, [])
  loaded[0].run('api')
  assert.deepEqual(ran, ['api'])
})
test('a broken mod is reported and the others still load', (t) => {
  const root = folder(t, { 'a.js': 'let x = ', 'b.js': '1', 'c.js': 'x'.repeat(1024 * 1024 + 1) })
  const { loaded, failed } = load(root)
  assert.deepEqual(
    loaded.map((mod) => mod.file),
    ['b.js'],
  )
  assert.deepEqual(
    failed.map(([file]) => file),
    ['a.js', 'c.js'],
  )
})
test('a mod cannot run by closing its function early', (t) => {
  const { loaded, failed, ran } = load(folder(t, { 'sly.js': '});ran.push(1);(function(){' }))
  assert.deepEqual([loaded.length, failed.length, ran.length], [0, 1, 0])
})
test('without a folder there are no mods', () => assert.deepEqual(mods.scripts('/nonexistent/mods'), []))
