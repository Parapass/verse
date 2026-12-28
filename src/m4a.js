// The tags of an M4A file, written as ID3v2.3 for the MP3 made from it, and
// the title and artist of an MP3.

const latin = (bytes) => String.fromCharCode(...bytes)

/** The atoms between two positions: [name, start, end] of what is in them. */
function* atoms(view, start, end) {
  while (start + 8 <= end) {
    let size = view.getUint32(start)
    let head = 8
    if (size === 1 && start + 16 <= end) {
      size = Number(view.getBigUint64(start + 8))
      head = 16
    } else if (size === 0) size = end - start
    if (size < head || start + size > end) return
    yield [latin(new Uint8Array(view.buffer, view.byteOffset + start + 4, 4)), start + head, start + size]
    start += size
  }
}

function find(view, path, start = 0, end = view.byteLength) {
  for (const name of path) {
    const found = [...atoms(view, start, end)].find((atom) => atom[0] === name)
    if (!found) return null
    // `meta` has a version before its atoms.
    start = found[1] + (name === 'meta' ? 4 : 0)
    end = found[2]
  }
  return [start, end]
}

const TEXTS = {
  '\xa9nam': 'title',
  '\xa9ART': 'artist',
  aART: 'albumArtist',
  '\xa9alb': 'album',
  '\xa9day': 'year',
  '\xa9gen': 'genre',
}

/** What the file says about itself; `duration` in seconds. Never throws. */
export function readTags(buffer) {
  const tags = {}
  try {
    const view = new DataView(buffer)
    const length = find(view, ['moov', 'mvhd'])
    if (length) {
      const wide = view.getUint8(length[0]) === 1
      const at = length[0] + (wide ? 20 : 12)
      tags.duration = (wide ? Number(view.getBigUint64(at + 4)) : view.getUint32(at + 4)) / view.getUint32(at)
    }
    const list = find(view, ['moov', 'udta', 'meta', 'ilst'])
    for (const [name, start, end] of list ? atoms(view, ...list) : []) {
      const data = find(view, ['data'], start, end)
      if (!data) continue
      const bytes = new Uint8Array(buffer, data[0] + 8, data[1] - data[0] - 8)
      if (TEXTS[name]) tags[TEXTS[name]] = new TextDecoder().decode(bytes).trim()
      else if (name === 'trkn' && bytes.length >= 4) tags.track = bytes[2] * 256 + bytes[3]
      else if (name === 'covr' && !tags.cover) tags.cover = bytes
    }
  } catch {}
  return tags
}

const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]

function frame(name, ...parts) {
  const size = parts.reduce((sum, part) => sum + part.length, 0)
  return [[...name].map((c) => c.charCodeAt(0)), u32(size), [0, 0], ...parts]
}

function textFrame(name, value) {
  // UTF-16 with a byte order mark.
  const bytes = [1, 0xff, 0xfe]
  for (let i = 0; i < value.length; i++) bytes.push(value.charCodeAt(i) & 255, value.charCodeAt(i) >> 8)
  return frame(name, bytes)
}

/** An ID3v2.3 tag, as bytes. */
export function writeTags(tags) {
  const parts = []
  const add = (name, value) => value && parts.push(...textFrame(name, String(value).slice(0, 1000)))
  add('TIT2', tags.title)
  add('TPE1', tags.artist)
  add('TPE2', tags.albumArtist)
  add('TALB', tags.album)
  add('TYER', /^\d{4}/.exec(tags.year)?.[0])
  add('TCON', tags.genre)
  add('TRCK', tags.track)
  if (tags.cover?.length) {
    const type = tags.cover[0] === 0x89 ? 'image/png' : 'image/jpeg'
    parts.push(...frame('APIC', [0, ...[...type].map((c) => c.charCodeAt(0)), 0, 3, 0], tags.cover))
  }
  const size = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(10 + size)
  // The size has 7 bits in each byte.
  out.set([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 127, (size >> 14) & 127, (size >> 7) & 127, size & 127])
  let at = 10
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

const syncsafe = (n) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]
const size7 = (b, at) => (b[at] << 21) | (b[at + 1] << 14) | (b[at + 2] << 7) | b[at + 3]

/** The ID3v2 tag that starts an MP3: its version, where its frames are and where
 *  the sound starts. Null for one that Verse can't change. */
function id3(bytes) {
  if (latin(bytes.subarray(0, 3)) !== 'ID3') return { version: 3, frames: [], end: 0 }
  const version = bytes[3]
  const end = 10 + size7(bytes, 6)
  // Other versions and flags (an extended header, say) are rare.
  if ((version !== 3 && version !== 4) || bytes[5] || end > bytes.length) return null
  const frames = []
  for (let at = 10; at + 10 <= end && bytes[at];) {
    const size =
      version === 4 ? size7(bytes, at + 4) : new DataView(bytes.buffer, bytes.byteOffset + at + 4).getUint32(0)
    if (at + 10 + size > end) return null
    frames.push([latin(bytes.subarray(at, at + 4)), at, at + 10 + size])
    at += 10 + size
  }
  return { version, frames, end }
}

function frameText(bytes) {
  const name = ['windows-1252', 'utf-16', 'utf-16be', 'utf-8'][bytes[0]] || 'windows-1252'
  return new TextDecoder(name).decode(bytes.subarray(1)).split('\0')[0].trim()
}

/** The title and artist of an MP3, or null when Verse can't add them. */
export function readMp3(buffer) {
  try {
    const bytes = new Uint8Array(buffer)
    const tag = id3(bytes)
    if (!tag) return null
    const text = (name) => {
      const found = tag.frames.find((frame) => frame[0] === name)
      return found ? frameText(bytes.subarray(found[1] + 10, found[2])) : ''
    }
    const tags = { title: text('TIT2'), artist: text('TPE1') }
    // The older tag, in the last 128 bytes.
    const old = bytes.subarray(-128)
    if (old.length === 128 && latin(old.subarray(0, 3)) === 'TAG') {
      const field = (at) =>
        latin(old.subarray(at, at + 30))
          .split('\0')[0]
          .trim()
      tags.title ||= field(3)
      tags.artist ||= field(33)
    }
    return tags
  } catch {
    return null
  }
}

/** The picture inside an MP3, as bytes, or null. */
export function mp3Cover(buffer) {
  try {
    const bytes = new Uint8Array(buffer)
    const found = id3(bytes)?.frames.find((frame) => frame[0] === 'APIC')
    if (!found) return null
    const data = bytes.subarray(found[1] + 10, found[2])
    // Encoding, then the type of picture as text and as a number, then a description.
    const wide = data[0] === 1 || data[0] === 2
    let at = data.indexOf(0, 1) + 2
    while (at < data.length && (data[at] || (wide && data[at + 1]))) at += wide ? 2 : 1
    at += wide ? 2 : 1
    return at < data.length ? data.slice(at) : null
  } catch {
    return null
  }
}

/** The parts of an MP3 with this title and artist, and all else as it was. */
export function nameMp3(buffer, { title, artist }) {
  const bytes = new Uint8Array(buffer)
  const tag = id3(bytes)
  const parts = []
  for (const [name, value] of [
    ['TIT2', title],
    ['TPE1', artist],
  ]) {
    if (!value) continue
    const [id, size, flags, text] = textFrame(name, value.slice(0, 1000))
    parts.push(id, tag.version === 4 ? syncsafe(text.length) : size, flags, text)
  }
  for (const [name, start, end] of tag.frames) {
    if ((name === 'TIT2' && title) || (name === 'TPE1' && artist)) continue
    parts.push(bytes.subarray(start, end))
  }
  const length = parts.reduce((sum, part) => sum + part.length, 0)
  const head = [0x49, 0x44, 0x33, tag.version, 0, 0, ...syncsafe(length)]
  return [Uint8Array.from(head), ...parts.map((part) => Uint8Array.from(part)), bytes.subarray(tag.end)]
}

/** A title and artist to suggest, from a file's name. */
export function guessNames(name) {
  // Downloaders add the ID in brackets.
  const plain = name
    .replace(/\.\w+$/, '')
    .replace(/\s*\[[\w-]{6,}\]$/, '')
    .trim()
  const [, artist, title] = /^(.+?) [-–—] (.+)$/.exec(plain) || []
  return title ? { title: title.trim(), artist: artist.trim() } : { title: plain, artist: '' }
}

/** A name for the MP3. Deezer puts it in an address as it is. */
export const mp3Name = (name) => (name.replace(/\.m4a$/i, '').replace(/[#%&?]/g, '') || 'song') + '.mp3'
