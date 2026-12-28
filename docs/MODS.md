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

Install the current Verse CLI and copy [play-counts.js](../examples/mods/play-counts.js) into the mods folder under that filename. Enable **Play counts** in Community mods. The default chart mode needs no Spotify installation, account or API key.

Verse reads [Kworb’s artist chart](https://kworb.net/spotify/artists.html) and requests a public song chart for each matching artist.

For songs missing there, Verse looks up the recording on Spotify by its ISRC (`isrc:…`) and reads the totals of the album it is on, which also fills in the album's other songs. It asks Spotify's servers what its web player asks, signed out, with the visitor token from Spotify's public embed pages. No page or browser is opened, so it takes hardly any memory. These are not documented for other apps, so Spotify can change them; the other sources then remain. Spotify sees the ISRC and album requested, and your IP address. Recordings it doesn't have, and songs that can't be told apart, stay blank. Some recordings are missing from Spotify's search. For those, Verse searches for the album's barcode (`upc:…`), then for its other songs in the list, and matches the title and length there, ignoring credits such as “(feat. …)”. Songs show `Loading…` until they are found, then the total, or `-` for none.

If Spotify doesn't answer, Verse also checks [Kworb’s monthly listener rankings](https://kworb.net/spotify/listeners.html). The first miss can take several seconds while Verse loads the directory. It saves artist names and IDs locally for seven days. Kworb sees which artist pages are requested.

For artists outside both rankings, Verse then sends the artist name to the [Hugging Face dataset search](https://huggingface.co/datasets/flaser381/spotify-avd). If exactly one of the returned names matches, Verse reads the visible popular track totals on that artist’s public Spotify page. This needs no Spotify account or API key. Spotify receives an artist page request without cookies. This can cover small artists but depends on the directory, page layout and which songs Spotify displays. Verse matches artist and title locally and displays the lifetime Spotify stream total. Missing artists, different titles and conflicting totals stay blank unless the optional lookup finds a match. Versions that share a title can be indistinguishable. You can set overrides by Deezer track ID in the file.

#### Optional coverage for uncharted artists

For tracks missing from both free sources, Verse can request [stream counts by ISRC](https://spotify.checkleaked.cc/spotify-play-count-api) through [spotify81 on RapidAPI](https://spotify.checkleaked.cc/sdk/node). This is an independent service. It requires your own subscribed RapidAPI key. Check the plan's quota and overage pricing before enabling it. Browsing a playlist can spend one request per uncached recording missing from both free sources.

Set `VERSE_SPOTIFY81_KEY` in the environment of the **Deezer desktop process** and restart Deezer completely. On Linux, make sure the desktop launcher inherits that environment variable. Keep the key out of the mod and repository. Unset it and restart to disable the lookup.

The desktop process sends the recording's ISRC to the provider and keeps the key out of the page. A zero from this provider displays as `<1,000`. Missing ISRCs and unavailable counts stay blank. An unsuccessful request can pause lookups for at least a minute.

Verse stores up to 2,000 recent totals locally. On the next lookup after a day it tries to refresh each total and keeps the previous value if offline.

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

|                                                                  |                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`                                                        | Version of this API, now 1                                                                                                                                                                                                                                                                                                                      |
| `track`                                                          | The current song: `id`, `title`, `artist`, `album`, `isrc`, `duration` in seconds, `art`                                                                                                                                                                                                                                                        |
| `view`                                                           | `''` (closed), `'side'` (sidebar) or `'lyrics'` (full screen)                                                                                                                                                                                                                                                                                   |
| `config`                                                         | Verse's settings                                                                                                                                                                                                                                                                                                                                |
| `player()`                                                       | Deezer's own player (`window.dzPlayer`). It belongs to Deezer and may change                                                                                                                                                                                                                                                                    |
| `on(event, listener)`                                            | Run `listener` on an event. Returns a function that stops it                                                                                                                                                                                                                                                                                    |
| `onStop(cleanup)`                                                | Run `cleanup` when the mod is turned off                                                                                                                                                                                                                                                                                                        |
| `addMenuItem({ label, icon, run })`                              | Add an item to track menus. `run(id)` gets the track's ID. Icons: `info`, `close`, `lyrics`, `side`, `download`, `folder`, `settings`, `expand`, `import`, `star`, `copy`                                                                                                                                                                       |
| `addTrackNumbers(get, label)`                                    | Show a number, such as plays, in a column of every tracklist, under `label`. `get(ids)` gets up to 50 track IDs and gives an object or `Map` from ID to number (or short text), or a promise of one. Leave out songs you have nothing for. Each song is asked for once. The column is there from the start, with "-" for songs without a number |
| `song(id)`                                                       | A promise of a song by its track ID: `id`, `title`, `artist`, `album`, `albumId`, `isrc`, `duration`. Empty where Deezer doesn't say                                                                                                                                                                                                            |
| `album(id)`                                                      | A promise of an album by its ID: `id`, `title`, `artist`, `upc`                                                                                                                                                                                                                                                                                 |
| `style(css)`, `pageStyle(css)`                                   | Add CSS to Verse's own panels, or to Deezer's page                                                                                                                                                                                                                                                                                              |
| `h(tag, props, ...children)`                                     | Create an element                                                                                                                                                                                                                                                                                                                               |
| `storage.get(key, fallback)`, `.set(key, value)`, `.remove(key)` | Keep JSON values for this mod                                                                                                                                                                                                                                                                                                                   |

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

A mod that throws while starting is undone. The error is shown under its name in settings, and in full in the page's console. An error in a listener is shown too, and Verse carries on.
