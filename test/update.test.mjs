import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import update from '../app/update.cjs'
import apply from '../installer/apply.cjs'

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'verse update '))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}
const SUM = 'a'.repeat(64)
const release = (changes) => ({
  tag_name: 'v1.10.0',
  assets: [{ name: 'verse-deezer-cli-1.10.0.tgz', digest: 'sha256:' + SUM, browser_download_url: 'https://evil.test' }],
  ...changes,
})

test('update: versions are numbers, not text', () => {
  assert.equal(update.isNewer('0.10.0', '0.9.9'), true)
  assert.equal(update.isNewer('1.0.0', '0.9.9'), true)
  assert.equal(update.isNewer('0.7.2', '0.7.2'), false)
  assert.equal(update.isNewer('0.7.1', '0.7.2'), false)
  assert.equal(update.isNewer('1.0.0-beta', '0.7.2'), false)
})

test('update: only a finished release with a checksum, from the repository', async () => {
  const ask = (changes) => update.latest(async () => Response.json(release(changes)))
  const found = await ask()
  assert.equal(found.url, 'https://github.com/Parapass/verse/releases/download/v1.10.0/verse-deezer-cli-1.10.0.tgz')
  assert.deepEqual([found.version, found.sha256], ['1.10.0', SUM])
  for (const changes of [
    { draft: true },
    { prerelease: true },
    { tag_name: 'v1.11.0' },
    { tag_name: '../1.10.0' },
    { assets: [] },
    { assets: [{ name: 'verse-deezer-cli-1.10.0.tgz' }] },
  ])
    assert.equal(await ask(changes), null, JSON.stringify(changes))
  await assert.rejects(update.latest(async () => new Response('', { status: 403 })))
})

test('update: the download has to be what GitHub says it is', async (t) => {
  const root = workspace(t)
  const made = path.join(root, 'package')
  fs.mkdirSync(path.join(made, 'installer'), { recursive: true })
  fs.writeFileSync(path.join(made, 'installer/apply.cjs'), '')
  fs.writeFileSync(path.join(made, 'package.json'), '{"version":"1.10.0"}')
  // From within, as other tars take C: for another computer.
  execFileSync('tar', ['-czf', 'verse.tgz', 'package'], { cwd: root })
  const bytes = fs.readFileSync(path.join(root, 'verse.tgz'))
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const dir = path.join(root, 'verse-installer')
  const get = (changes) =>
    update.download({ version: '1.10.0', sha256, ...changes }, dir, async () => new Response(bytes))

  await assert.rejects(get({ sha256: SUM }), /damaged/)
  assert.ok(!fs.existsSync(dir))
  await assert.rejects(get({ version: '1.11.0' }), /Not version/)
  const place = await get()
  assert.ok(fs.existsSync(path.join(place, 'installer/apply.cjs')))
  // What the failed one left is gone.
  assert.equal(fs.readdirSync(dir).length, 1)
})

test('update: only an installed Verse updates itself', () => {
  assert.equal(update.installed(), null)
  const archive = path.join(path.resolve('/Deezer/resources'), 'app.asar')
  assert.deepEqual(update.installed(path.join(archive, 'verse-mod')), { archive })
  const folder = path.resolve('/data/verse-cli/mod-aB3dE6')
  assert.deepEqual(update.installed(folder, { XDG_DATA_HOME: '/data' }), {
    shortcut: path.join('/data', 'applications/deezer-desktop.desktop'),
  })
})

test('update: opens what the new shortcut starts, and tells once why it failed', (t) => {
  const root = workspace(t)
  const shortcut = path.join(root, 'deezer.desktop')
  fs.writeFileSync(shortcut, '[Desktop Entry]\nExec="/usr/bin/electron" "/data/mod-abcdef" %U\n')
  assert.deepEqual(apply.opening({ shortcut }), ['/usr/bin/electron', ['/data/mod-abcdef']])

  const note = path.join(root, 'update.json')
  assert.equal(update.takeNote(note), '')
  fs.writeFileSync(note, '{"problem":"No"}')
  assert.deepEqual([update.takeNote(note), update.takeNote(note)], ['No', ''])
})
