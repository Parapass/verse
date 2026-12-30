# Shared code

Verse for Deezer Desktop and Verse for Android both use the files here, so a fix or a new setting reaches both.

| File                                       |                                                          |
| ------------------------------------------ | -------------------------------------------------------- |
| `spicy.js`, `deezer.js`, `translations.js` | Finding lyrics. Each app passes in how it makes requests |
| `sources.js`                               | Which source of lyrics goes first, and which are off     |
| `cache.js`                                 | Lyrics kept on the device                                |
| `ttml.js`, `rows.js`, `timing.js`          | Reading lyrics, tidying lines, and what is lit up when   |
| `lyrics-view.js`                           | The lyrics on screen                                     |
| `settings.js`, `colors.js`                 | Settings, their defaults, and the app colors             |
| `menus.js`                                 | The order of the entries in menus                        |
| `events.js`, `util.js`                     | Small helpers                                            |

**Change these files here only.** Android has a copy in `web/shared/`, and its build fails if that copy was edited. After a change:

1. Run `npm test` here.
2. In the Android repository run `tools/sync_shared.py`, then its tests.

Nothing here may depend on one app: no Deezer page elements, no `dzPlayer`, no `VerseNative`, and nothing imported from outside this folder. Pass such things in as arguments.
