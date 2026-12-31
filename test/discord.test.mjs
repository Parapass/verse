import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { activity, createDiscord, frame, places, reader } from '../app/discord.cjs'

const song = {
  id: '3135556',
  title: 'Harder, Better, Faster, Stronger',
  artists: 'Daft Punk',
  album: 'Discovery',
  art: 'https://e-cdns-images.dzcdn.net/images/cover/abc/800x800.jpg',
  duration: 224,
}

test('Discord: a song looks as Spotify’s does', () => {
  const shown = activity(song, 1000)
  assert.equal(shown.type, 2, 'Listening to')
  assert.deepEqual([shown.details, shown.state], [song.title, 'Daft Punk'])
  assert.deepEqual(shown.assets, { large_image: song.art, large_text: 'Discovery' })
  assert.deepEqual(shown.timestamps, { start: 1000, end: 225000 })
  assert.deepEqual(shown.buttons, [
    { label: 'Listen on Deezer', url: 'https://www.deezer.com/track/3135556' },
    {
      label: 'Listen on Spotify',
      url: 'https://open.spotify.com/search/' + encodeURIComponent(song.title + ' ').replace(/%20$/, ''),
    },
  ])
})

test('Discord: the user’s own songs have no link, and names have the length it takes', () => {
  const own = activity({ ...song, id: '-5', art: 'data:image/png;base64,x', title: 'x'.repeat(200), artists: 'A' }, 0)
  assert.deepEqual([own.buttons, own.details_url, own.assets], [undefined, undefined, undefined])
  assert.equal(own.details.length, 128)
  assert.equal(own.state.length, 2)
  assert.equal(activity({ id: '1' }, 0), null)
})

test('Discord: what follows “Listening to” is the user’s choice', () => {
  const shown = (more) => activity({ ...song, ...more }, 0).status_display_type
  assert.deepEqual(
    [shown({}), shown({ line: 'Artist' }), shown({ line: 'Song' }), shown({ line: 'Deezer' })],
    [1, 1, 2, 0],
  )
  assert.equal(shown({ line: 'toString' }), 1)
  assert.equal(shown({ artists: '' }), 0, 'No artist to show')
})

test('Discord: the time and the button can be left out', () => {
  const shown = activity({ ...song, time: false, button: false, spotifyButton: false }, 0)
  assert.deepEqual([shown.timestamps, shown.buttons], [undefined, undefined])
  assert.ok(shown.details_url)
})

test('Discord: the Spotify button opens the song, or looks for it', () => {
  const link = (more) => activity({ ...song, button: false, ...more }, 0).buttons[0].url
  const isrc = 'GBDUW0000059'
  assert.equal(link({ isrc }), 'https://open.spotify.com/search/isrc%3AGBDUW0000059')
  assert.equal(link({ isrc, spotify: 'a'.repeat(22) }), 'https://open.spotify.com/track/' + 'a'.repeat(22))
  assert.equal(link({ isrc: 'x', title: 'A/B', artist: 'C' }), 'https://open.spotify.com/search/A%2FB%20C')
})

test('Discord: says when it isn’t there, but not before it was needed', (t) => {
  const discord = createDiscord({ id: '1', where: () => [] })
  t.after(() => discord.stop())
  assert.equal(discord.missing, false)
  discord.show(song, 0)
  assert.equal(discord.missing, true)
})

test('Discord: where it listens', () => {
  assert.equal(places('win32')[0], '\\\\?\\pipe\\discord-ipc-0')
  const found = places('linux', { XDG_RUNTIME_DIR: '/run/user/1' })
  assert.equal(found[0], path.join('/run/user/1', 'discord-ipc-0'))
  assert.ok(found.includes(path.join('/run/user/1/app/com.discordapp.Discord', 'discord-ipc-0')))
})

/** A pretended Discord. `got` has what it was sent. */
async function pretend(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'vd'))
  const place = process.platform === 'win32' ? '\\\\?\\pipe\\verse-' + path.basename(folder) : path.join(folder, 'ipc')
  const got = []
  let peer
  const waiting = []
  const server = net.createServer((socket) => {
    peer = socket
    const read = reader((kind, data) => {
      got.push([kind, data])
      if (kind === 0) socket.write(frame(1, { cmd: 'DISPATCH', evt: 'READY' }))
      waiting.splice(0).forEach((run) => run())
    })
    socket.on('data', read)
    socket.on('error', () => {})
  })
  await new Promise((resolve) => server.listen(place, resolve))
  t.after(() => {
    peer?.destroy()
    server.close()
    fs.rmSync(folder, { recursive: true, force: true })
  })
  const until = async (count) => {
    while (got.length < count) await new Promise((resolve) => waiting.push(resolve))
  }
  return { place, got, until, peer: () => peer }
}

test('Discord: shows a song, moves with it, and goes when it is paused', async (t) => {
  const { place, got, until, peer } = await pretend(t)
  let time = 1_000_000
  const discord = createDiscord({ id: '123', where: () => [place + '-none', place], now: () => time })
  t.after(() => discord.stop())
  discord.show(song, 10)
  await until(2)
  assert.deepEqual(got[0], [0, { v: 1, client_id: '123' }])
  const { cmd, args } = got[1][1]
  assert.deepEqual([cmd, args.pid], ['SET_ACTIVITY', process.pid])
  assert.equal(args.activity.timestamps.start, 990_000)
  assert.equal(discord.missing, false)

  // As time goes on there is nothing new to tell, but a jump is.
  time += 5000
  discord.show(song, 15.4)
  discord.show(song, 100)
  await until(3)
  assert.equal(got[2][1].args.activity.timestamps.start, 905_000)
  discord.show(null)
  await until(4)
  assert.equal(got[3][1].args.activity, null)

  peer().write(frame(3, { ping: 1 }))
  await until(5)
  assert.deepEqual(got[4], [4, { ping: 1 }])
})

test('Discord: skipping through songs sends no more than it takes, and ends on the last', async (t) => {
  const { place, got, until } = await pretend(t)
  let time = 1_000_000
  const discord = createDiscord({ id: '123', where: () => [place], now: () => time })
  t.after(() => discord.stop())
  discord.show(song, 0)
  await until(2)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (let i = 0; i < 20; i++) discord.show({ ...song, title: 'Song ' + i }, 0)
  await until(6)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(got.length, 6)
  time += 20100
  t.mock.timers.tick(20100)
  await until(7)
  assert.equal(got[6][1].args.activity.details, 'Song 19')
})
