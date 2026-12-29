# Community mods

A mod is one JavaScript file that adds something to Verse on the desktop. You don't need to rebuild or change Verse.

> [!WARNING]
> A mod you turn on runs inside Deezer's page and can do anything you can do there, including reading your account. There is no sandbox and nobody has reviewed it. Only use mods from people you trust, and read the file first.

## Install a mod

1. Put the `.js` file in the mods folder. Create the folder if it isn't there.

   | System  | Folder                                                    |
   | ------- | --------------------------------------------------------- |
   | Linux   | `~/.config/Verse/mods` (or `$XDG_CONFIG_HOME/Verse/mods`) |
   | Windows | `%APPDATA%\Verse\mods`                                    |
   | macOS   | `~/Library/Application Support/Verse/mods`                |

2. Restart Deezer.
3. Turn the mod on under Verse settings › Modules › Community mods. New mods are always off, and none of their code runs until you turn them on.

Turning a mod off undoes what it did through the API below. To remove it, delete the file. Updating Verse keeps your mods.

### Play counts

[play-counts.js](../examples/mods/play-counts.js) shows Spotify stream totals in tracklists. It needs no Spotify account. Keep its filename, as Verse looks for it. Songs show `-` when no total is found.

It looks for totals in this order and stops when it finds them:

1. [Kworb](https://kworb.net/spotify/artists.html)'s charts, by artist
2. Spotify, by the album's barcode or the recording's ISRC, signed out
3. The artist's public Spotify page, found through Kworb or a [Hugging Face dataset](https://huggingface.co/datasets/flaser381/spotify-avd)
4. [spotify81](https://spotify.checkleaked.cc/spotify-play-count-api) on RapidAPI, only if you set it up

These services see your IP address and the artist, album or recording that is looked up. Totals are kept on your device and refreshed after a day. Which Spotify album each song is on is kept in `play-counts.json`, next to the mods folder, since Spotify allows few searches. Delete it to start over.

For spotify81, set your own RapidAPI key as `VERSE_SPOTIFY81_KEY` in Deezer's environment and restart Deezer. One playlist can use many requests, so check your plan's limits and prices first.

While it is on, switches under Community mods choose where the column shows: albums, playlists, favorite songs, artist pages and other lists. Nothing is looked up where it is off.

## Write a mod

Start from one of the [examples](../examples/mods). This is a whole mod:

```js
// @name Now playing title
// @description Shows the song in the window title.

const show = (track) => (document.title = track.title + ' · ' + track.artist)
show(verse.track)
verse.on('track', show)
```

The comment lines at the top give the name and description shown in settings. File names may use letters, digits, `-`, `_` and `.`, and files can be up to 1 MB. The file is the body of a function that gets `verse`, so `import` doesn't work, and nothing you declare leaks out.

### `verse`

|                                                                  |                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`                                                        | Version of this API, now 1                                                                                                                                                                                                                                                                                                                                                              |
| `track`                                                          | The current song: `id`, `title`, `artist`, `album`, `isrc`, `duration` in seconds, `art`                                                                                                                                                                                                                                                                                                |
| `view`                                                           | `''` (closed), `'side'` (sidebar) or `'lyrics'` (full screen)                                                                                                                                                                                                                                                                                                                           |
| `config`                                                         | Verse's settings                                                                                                                                                                                                                                                                                                                                                                        |
| `player()`                                                       | Deezer's own player (`window.dzPlayer`). It belongs to Deezer and may change                                                                                                                                                                                                                                                                                                            |
| `on(event, listener)`                                            | Run `listener` on an event. Returns a function that stops it                                                                                                                                                                                                                                                                                                                            |
| `onStop(cleanup)`                                                | Run `cleanup` when the mod is turned off                                                                                                                                                                                                                                                                                                                                                |
| `addMenuItem({ label, icon, run })`                              | Add an item to track menus. `run(id)` gets the track's ID. Icons: `info`, `close`, `lyrics`, `side`, `download`, `folder`, `settings`, `expand`, `import`, `star`, `copy`                                                                                                                                                                                                               |
| `addTrackNumbers(get, label)`                                    | Show a number, such as plays, in a column of tracklists, under `label`. The user chooses where; search never has it. `get(ids)` gets up to 50 track IDs and gives an object or `Map` from ID to number (or short text), or a promise of one. Leave out songs you have nothing for. Each song is asked for once. The column is there from the start, with "-" for songs without a number |
| `song(id)`                                                       | A promise of a song by its track ID: `id`, `title`, `artist`, `album`, `albumId`, `isrc`, `duration`. Empty where Deezer doesn't say                                                                                                                                                                                                                                                    |
| `album(id)`                                                      | A promise of an album by its ID: `id`, `title`, `artist`, `upc`                                                                                                                                                                                                                                                                                                                         |
| `style(css)`, `pageStyle(css)`                                   | Add CSS to Verse's own panels, or to Deezer's page                                                                                                                                                                                                                                                                                                                                      |
| `h(tag, props, ...children)`                                     | Create an element                                                                                                                                                                                                                                                                                                                                                                       |
| `storage.get(key, fallback)`, `.set(key, value)`, `.remove(key)` | Keep JSON values for this mod                                                                                                                                                                                                                                                                                                                                                           |

`track`, `config` and what events pass are copies: changing them changes nothing in Verse.

| Event    | When                                | Passes                                                                                               |
| -------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `track`  | Another song                        | The track                                                                                            |
| `view`   | The sidebar or lyrics open or close | The view                                                                                             |
| `lyrics` | Other lyrics are shown              | `{ source, writers, rows }`, each row with `at`, `end`, `text`, `words`, `background`, `translation` |
| `config` | A setting changed                   | The settings                                                                                         |

For a slow track lookup, `get(ids, publish)` can call `publish(id, value)` to display a count, or text such as `Loading…`, before the rest of the batch finishes. An empty text takes it away. Return the full batch as usual.

### Clean up

Listeners, menu items and styles added through `verse` disappear by themselves when the mod is turned off. Undo everything else in `onStop`, such as elements, timers and your own `addEventListener`.

### Errors

A mod that throws while starting is undone. The error is in the page's console. So is an error in a listener, and Verse carries on.
