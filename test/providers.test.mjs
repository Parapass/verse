import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { runInNewContext } from 'node:vm'
import { setTimeout as wait } from 'node:timers/promises'
import providers from '../app/providers.cjs'

test('migrate only provider IDs, apply edits, merge for distribution', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'verse-'))
  const file = join(dir, 'local.json')
  const out = join(dir, 'providers.json')
  const storage = {
    'verse.provider.22': 'Previous',
    'verse.cfg': 'unrelated',
    getItem(k) {
      return this[k]
    },
    setItem(k, v) {
      this[k] = v
    },
  }
  const ctx = { window: {}, localStorage: storage, location: { origin: 'https://www.deezer.com' } }
  const page = Object.assign(new EventEmitter(), {
    executeJavaScript: async (code) => runInNewContext(code, ctx),
    isDestroyed: () => false,
  })

  await providers.attach(page, file, async () => ({ 99: 'Shared' }))
  try {
    assert.deepEqual(providers.read(file), { 22: 'Previous' })
    assert.equal(ctx.window.verseProviderDefaults[99], 'Shared')

    ctx.window.verseProviderChanges = { 22: '', 312: 'New name' }
    await wait(600)
    assert.deepEqual(providers.read(file), { 312: 'New name' })

    providers.write(out, { 4: 'Example' })
    providers.merge(file, out)
    assert.deepEqual(providers.read(out), { 4: 'Example', 312: 'New name' })

    assert.throws(() => providers.clean({ '../bad': 'Bad' }))
  } finally {
    page.emit('destroyed')
  }
})

test('remote snapshot replaces old defaults without affecting overrides or last good data on failure', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'verse-'))
  const cache = join(dir, 'providers.shared.json')
  const local = join(dir, 'providers.json')
  providers.write(local, { 3: 'Custom' })
  providers.write(cache, { 4: 'Old' })

  assert.deepEqual(await providers.refresh(cache, async () => '{"3":"Shared"}'), { 3: 'Shared' })

  for (const load of [
    async () => {
      throw Error('offline')
    },
    async () => '<html>',
    async () => '{"bad":"name"}',
    async () => '[]',
  ]) {
    assert.equal(await providers.refresh(cache, load), null)
    assert.deepEqual(providers.read(cache), { 3: 'Shared' })
  }

  assert.deepEqual(providers.read(local), { 3: 'Custom' })
})
