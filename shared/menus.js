// The order of song, album and playlist menus. Each list is a group, with a
// line between two groups. Entries the apps don't know go where 'other' is.
// Android reads this file as text too, so keep it a plain list of lists.
export const MENU_GROUPS = [
  ['playlist', 'favorite', 'remove', 'queue', 'next', 'download'],
  ['ban', 'mix', 'album', 'artist', 'other', 'credits', 'details', 'sleep', 'shortcut', 'pin'],
  ['share', 'report'],
]
