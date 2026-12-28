// Covers for local songs (tweak `covers`). Deezer keeps no cover for songs uploaded
// under My MP3s and shows a gray picture. Verse keeps them in this browser profile,
// by song, and shows them instead. They come from the song's menu (menus.js) or from
// the file as it is uploaded (uploads.js).
import { h } from '../shared/util.js'
import { currentSong, on } from './core/app.js'
import { gateway } from './core/gateway.js'
import { enabled, mountModule } from './core/modules.js'
import { uploadFor } from './local-songs.js'
import { mp3Cover, readTags } from './m4a.js'

const SIZE = 800

// ------------------------------------------------------------- keeping them

const STORE = 'covers'
let opened
const database = () =>
  (opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('verse-covers', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  }))
/** Run one request on the store, and wait until it is saved. */
async function stored(mode, run) {
  const transaction = (await database()).transaction(STORE, mode)
  const request = run(transaction.objectStore(STORE))
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result)
    transaction.onerror = transaction.onabort = () => reject(transaction.error)
  })
}

/** Addresses of the covers, by song. */
const urls = new Map()
function setUrl(id, blob) {
  // The old address stays valid: the page may still draw it.
  if (blob) urls.set(id, URL.createObjectURL(blob))
  else urls.delete(id)
}
const loaded = stored('readonly', (store) => store.getAllKeys())
  .then(async (ids) => {
    const blobs = await stored('readonly', (store) => store.getAll())
    ids.forEach((id, i) => urls.has(id) || setUrl(id, blobs[i]))
  })
  .catch((error) => console.warn('Verse covers', error?.message))

/** The cover the user has for a song, or ''. */
export const coverOf = (id) => (enabled.covers && urls.get(String(id))) || ''

/** Keep `picture` (a Blob) for a song, or forget its cover without one. */
export async function setCover(id, picture) {
  let blob = null
  if (picture) {
    const image = await createImageBitmap(picture)
    const scale = Math.min(1, SIZE / Math.max(image.width, image.height))
    const canvas = new OffscreenCanvas(Math.round(image.width * scale), Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    image.close()
    blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
  }
  await stored('readwrite', (store) => (blob ? store.put(blob, String(id)) : store.delete(String(id))))
  setUrl(String(id), blob)
  draw()
}

/** The cover inside an MP3 or M4A file, or null. */
export async function coverIn(file) {
  const source = await file.arrayBuffer()
  const cover = /\.(m4a|mp4)$/i.test(file.name) ? readTags(source).cover : mp3Cover(source)
  return cover?.length ? new Blob([cover]) : null
}

/** Ask for a picture, or a song file with one inside. */
export function chooseCover(id, failed) {
  const input = h('input', { type: 'file', accept: 'image/*,.mp3,.m4a,audio/mpeg,audio/mp4' })
  input.onchange = async () => {
    const [file] = input.files
    if (!file) return
    try {
      const song = /\.(mp3|m4a|mp4)$/i.test(file.name)
      const picture = song ? await coverIn(file) : file
      if (!picture) return failed('This file has no cover inside. Choose a picture instead.')
      await setCover(id, picture)
    } catch {
      failed('This picture can’t be read. Try a JPEG or PNG.')
    }
  }
  input.click()
}

// ------------------------------------------------------------- new uploads

/** Covers of files on their way to Deezer: { title, artist, cover, until }. */
let expected = []
let looking = 0
/** A song only has an ID, to keep its cover by, once Deezer has it. */
export function expectCovers(songs) {
  if (!enabled.covers) return
  expected.push(...songs.map((song) => ({ ...song, until: Date.now() + 15 * 60000 })))
  if (expected.length && !looking) looking = setTimeout(look, 4000)
}
async function look() {
  try {
    await loaded
    const list = await gateway('personal_song.getList', { start: 0, nb: 2000 })
    for (const song of [...expected]) {
      const found = uploadFor(list?.data || [], song, (id) => urls.has(id))
      if (!found) continue
      expected.splice(expected.indexOf(song), 1)
      await setCover(String(found.SNG_ID), song.cover).catch(() => {})
    }
  } catch {}
  expected = enabled.covers ? expected.filter(({ until }) => until > Date.now()) : []
  looking = expected.length ? setTimeout(look, 8000) : 0
}

// ------------------------------------------------------------ showing them

/** What Deezer's picture address has for "no picture". */
const NONE = /\/images\/cover\/(d41d8cd98f00b204e9800998ecf8427e)?\//
const PLAYER = '#page_player [data-testid=item_cover]'

/** The song that a picture is for, from the data Deezer's React components
 *  hold: a row ({ id, type: 'song' }) or the song itself. */
function songOf(image) {
  if (image.closest(PLAYER)) return String(currentSong().SNG_ID || '')
  let fiber = image[Object.keys(image).find((key) => key.startsWith('__reactFiber'))]
  for (let i = 0; fiber && i < 30; i++, fiber = fiber.return) {
    const props = fiber.memoizedProps
    if (!props || typeof props !== 'object') continue
    if (props.value?.type === 'song' && props.value.id) return String(props.value.id)
    for (const value of [props.value, props.song, props.track, props.data, props.item])
      if (value?.SNG_ID) return String(value.SNG_ID)
  }
  return ''
}

/** Deezer's own address of the pictures that show one of ours. */
const originals = new Map()
function draw() {
  for (const [image, { src, ours }] of originals) {
    // Taken away, or React has put another picture in it.
    if (!image.isConnected || image.getAttribute('src') !== ours) originals.delete(image)
    // It may be for another song by now, also without a cover at Deezer.
    else if (coverOf(songOf(image)) !== ours) {
      originals.delete(image)
      image.setAttribute('src', src)
    }
  }
  if (!enabled.covers || !urls.size) return
  for (const image of document.querySelectorAll('img[src*="/images/cover/"]')) {
    if (!NONE.test(image.src) && !image.closest(PLAYER + ',[role=row]')) continue
    const ours = coverOf(songOf(image))
    if (!ours) continue
    originals.set(image, { src: image.getAttribute('src'), ours })
    image.removeAttribute('srcset')
    image.setAttribute('src', ours)
  }
}

mountModule('covers', () => {
  const observer = new MutationObserver(draw)
  observer.observe(document.body, { childList: true, attributeFilter: ['src'], subtree: true })
  const stop = on('track', draw)
  loaded.then(draw)
  return () => {
    observer.disconnect()
    stop?.()
    for (const [image, { src, ours }] of originals)
      if (image.getAttribute('src') === ours) image.setAttribute('src', src)
    originals.clear()
  }
})
