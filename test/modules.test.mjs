import test from 'node:test'
import assert from 'node:assert/strict'
import { TWEAKS, createModules as create } from '../src/core/module-flags.js'
test('module lifecycle, idempotence, persistence and independent flags', () => {
  let data = 'invalid',
    listeners = 0
  const storage = {
    getItem: () => data,
    setItem: (_, value) => {
      data = value
    },
  }
  const modules = create(storage)
  modules.mount('menu', () => {
    listeners++
    return () => listeners--
  })
  modules.set('menu', true)
  assert.equal(listeners, 1)
  modules.set('menu', false)
  modules.set('menu', false)
  assert.equal(listeners, 0)
  modules.set('lyrics', false)
  const restored = create(storage)
  assert.equal(restored.state.sidebar, true)
  assert.equal(restored.state.lyrics, false)
  assert.equal(restored.state.menu, false)
  modules.set('menu', true)
  assert.equal(listeners, 1)
})
test('storage failure does not partially switch a module', () => {
  const modules = create({
    getItem: () => null,
    setItem: () => {
      throw Error('storage full')
    },
  })
  assert.throws(() => modules.set('menu', false))
  assert.equal(modules.state.menu, true)
})
test('Compact tracklists stay off until turned on', () => {
  let data = null
  const storage = {
    getItem: () => data,
    setItem: (_, value) => {
      data = value
    },
  }
  assert.equal(create(storage).state.compact, false)
  create(storage).set('compact', true)
  assert.equal(create(storage).state.compact, true)
})

test('changing a module preserves flags from a different edition or window', () => {
  let data = '{}'
  const modules = create({
    getItem: () => data,
    setItem: (_, value) => {
      data = value
    },
  })
  data = JSON.stringify({ localLyrics: false, sidebar: false })
  modules.set('menu', false)
  assert.deepEqual(JSON.parse(data), { localLyrics: false, sidebar: false, menu: false })
})

test('a mod is off until turned on, and cannot take a built-in name', () => {
  let data = '{"mod:old":true}'
  const storage = { getItem: () => data, setItem: (_, value) => (data = value) }
  const modules = create(storage)
  let runs = 0
  for (const id of ['mod:new', 'mod:old']) {
    modules.add(id)
    modules.mount(id, () => void runs++)
  }
  assert.equal(runs, 1)
  modules.set('mod:new', true)
  assert.equal(runs, 2)
  assert.equal(JSON.parse(data)['mod:new'], true)
  assert.throws(() => modules.add('lyrics'), /already/)
})

test('Tweaks: each has a switch, and Tweaks is over them all', () => {
  let data = JSON.stringify({ rail: false })
  const storage = { getItem: () => data, setItem: (_key, value) => (data = value) }
  const modules = create(storage)
  const running = new Set()
  let starts = 0
  for (const id of ['details', 'rail', 'links']) {
    modules.mount(id, () => {
      starts++
      running.add(id)
      return () => running.delete(id)
    })
  }
  assert.deepEqual([...running], ['details', 'links'])
  modules.set('links', false)
  assert.deepEqual([...running], ['details'])

  modules.set('tweaks', false)
  assert.deepEqual([...running], [])
  assert.equal(modules.state.details, false)
  modules.set('rail', true) // waits for Tweaks
  assert.deepEqual([...running], [])

  modules.set('tweaks', true)
  assert.deepEqual([...running].sort(), ['details', 'rail'])
  assert.equal(starts, 4)
  assert.deepEqual(JSON.parse(data), { rail: true, links: false, tweaks: true })
  assert.equal(create(storage).state.links, false)
})

test('one switch can stand for several tweaks, and every tweak has one', () => {
  const ids = Object.values(TWEAKS).flatMap((group) => group.flatMap(([each]) => each))
  assert.equal(new Set(ids).size, ids.length)
  const { state } = create({ getItem: () => '{"links":false}', setItem() {} })
  assert.deepEqual([state.links, state.top, state.compact], [false, true, false])
  for (const id of ids) assert.equal(typeof state[id], 'boolean')
})
