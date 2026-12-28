// Songs the user uploaded under My MP3s.

/** Uploads have negative IDs. */
export const isLocal = (id) => /^-\d{1,20}$/.test(String(id))

const plain = (text) =>
  String(text || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
/** The uploaded song with these names that has no cover yet, or undefined. */
export const uploadFor = (songs, { title, artist }, has) =>
  songs.find(
    (song) =>
      isLocal(song?.SNG_ID) &&
      !has(String(song.SNG_ID)) &&
      plain(song.SNG_TITLE) === plain(title) &&
      (!artist || !song.ART_NAME || plain(song.ART_NAME) === plain(artist)),
  )
