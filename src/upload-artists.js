// The artist of uploaded songs. In Deezer's queue these can have an empty list
// of artists beside their artist's name. Deezer's page copes, but its desktop
// app then tells the system, and with it scrobblers, that there is no artist.
// So the list is filled in on the copy of the song that the player hands out.
import { gateway } from './core/gateway.js'
import { player } from './core/app.js'

// Uploads have negative IDs.
const isUpload = (song) => Number(song?.SNG_ID) < 0

/** What a song's list of artists should be, or null to leave it alone. */
export function artistsOf(song, known) {
  if (!isUpload(song) || song.ARTISTS?.some((artist) => artist?.ART_NAME)) return null
  const name = song.ART_NAME?.trim() || known.get(String(song.SNG_ID))
  return name ? [{ ART_ID: song.ART_ID, ART_NAME: name }] : null
}

/** Start filling artists in. Returns how to stop. */
export function fillArtists() {
  /** Names from My MP3s, by song, for songs in the queue without any. */
  const known = new Map()
  let looked = 0
  async function look() {
    // The name may have been added in Deezer since.
    if (Date.now() - looked < 60000) return
    looked = Date.now()
    try {
      const list = await gateway('personal_song.getList', { start: 0, nb: 2000 })
      for (const song of list?.data || []) {
        const name = song?.ART_NAME || song?.ARTISTS?.[0]?.ART_NAME
        if (name) known.set(String(song.SNG_ID), name)
      }
    } catch {}
  }

  let wrapped = null
  let original
  function patched(...args) {
    const song = original.apply(this, args)
    try {
      if (!args.length && isUpload(song)) {
        const artists = artistsOf(song, known)
        if (artists) {
          song.ARTISTS = artists
          song.ART_NAME ||= artists[0].ART_NAME
        } else if (!song.ARTISTS?.length) look()
      }
    } catch {}
    return song
  }
  function wrap() {
    const current = player()
    if (!current?.getCurrentSong || current.getCurrentSong === patched) return
    original = current.getCurrentSong
    current.getCurrentSong = patched
    wrapped = current
  }
  wrap()
  // The player may come later than Verse.
  const timer = setInterval(wrap, 600)
  return () => {
    clearInterval(timer)
    if (wrapped?.getCurrentSong === patched) wrapped.getCurrentSong = original
  }
}
