// What of a play is scrobbled, and when, by the settings on the Sharing page.

/** Last.fm takes no shorter songs, and counts long ones after four minutes. */
const SHORTEST = 30
const LONG = 240

/** Whether a play of `seconds` of a song counts. `length` is the song's. */
export function countsAsPlayed(seconds, length, { scrobbleAt, scrobbleLong }) {
  if (!(length > SHORTEST)) return false
  const needed = (length * scrobbleAt) / 100
  return seconds >= (scrobbleLong ? Math.min(needed, LONG) : needed)
}

/** "(feat. …)", as Deezer has it at the end of a title or before "(Remix)". */
const GUESTS = /\s*(?:\((?:feat|ft)\.?\s[^()]*\)|\[(?:feat|ft)\.?\s[^[\]]*\])/gi

/** The song as it is sent, or null for one that isn't. */
export function songToScrobble(song, { scrobbleMain, scrobbleFeat, scrobbleUploads }) {
  // The user's own uploads have negative IDs.
  if (!scrobbleUploads && String(song.id).startsWith('-')) return null
  return {
    ...song,
    title: (!scrobbleFeat && song.title?.replace(GUESTS, '').trim()) || song.title,
    artist: (!scrobbleMain && song.artists) || song.artist,
  }
}
