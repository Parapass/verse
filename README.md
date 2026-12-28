# Verse for Deezer

Verse adds synced lyrics, a Now Playing sidebar and other improvements to the Deezer desktop app.

> Verse is unofficial. It is not made, endorsed or supported by Deezer, Spicy Lyrics or Spotify. Use it at your own risk.

## Features

- **Lyrics:** synced word by word where available, full screen or in the sidebar, with translations. You can import your own TTML files.
- **Now Playing:** artwork, lyrics and credits in a resizable sidebar.
- **Track menus:** right-click a song to open its menu.
- **Look:** change Deezer's app color, the lyrics font and background and, on Linux, the app icon.
- **Community mods:** add features made by other people, such as Spotify play counts. See [docs/MODS.md](docs/MODS.md).

**Tweaks** are small extras, each with its own switch:

| Tweak                   | What it does                                            |
| ----------------------- | ------------------------------------------------------- |
| Track details           | Shows the label, ISRC, UPC and release date             |
| M4A uploads             | Converts M4A files to MP3 so that you can upload them   |
| Covers for local songs  | Adds covers to your uploaded songs, on this device only |
| Real release dates      | Shows an album's own release date, not the original one |
| New releases right away | Checks for new music from artists you follow more often |
| Copyright symbols       | Adds © and ℗ to the copyright lines of albums           |
| Direct share links      | Copies deezer.com links instead of short ones           |
| Heart next to the time  | Moves the heart in tracklists to make room for titles   |
| More top tracks         | Shows up to ten top tracks on artist pages              |
| Compact tracklists      | Fits more songs on the screen (off by default)          |
| Player scrollbar        | Ends the page's scrollbar above the player              |

## Install

You need the Deezer desktop app and [Node.js](https://nodejs.org) 22 or later.

1. Download the `.tgz` file from the newest [release](https://github.com/Parapass/verse/releases).
2. Quit Deezer completely, also from the tray.
3. Run this in the folder with the download:

   ```sh
   npm install --global --ignore-scripts ./verse-deezer-cli-0.6.1.tgz
   verse install
   ```

4. Open Deezer as usual. The gear in the top bar opens Verse settings.

| Command           | What it does                              |
| ----------------- | ----------------------------------------- |
| `verse status`    | Shows whether Deezer and Verse were found |
| `verse update`    | Applies a newer version of Verse          |
| `verse repair`    | Puts Verse back after a Deezer update     |
| `verse uninstall` | Removes Verse from Deezer                 |

If Deezer isn't found, add `--archive "/path/to/app.asar"`. To remove Verse completely, run `verse uninstall`, then `npm uninstall --global verse-deezer-cli`.

### Supported systems

- **Linux:** tested with the Arch-style system package. Flatpak and Snap don't work.
- **Windows:** not yet tested in the real app. The Microsoft Store version doesn't work.
- **macOS:** not yet tested in the real app. Verse doesn't change signed apps, so it may refuse to install.

If Deezer doesn't start or play, quit it and run `verse uninstall`.

## Lyrics

Lyrics come from [Spicy Lyrics](https://spicylyrics.org), or from Deezer when Spicy Lyrics has none. Translations come from [lrc.red](https://lrc.red) or Deezer.

To use your own Spicy Lyrics client key (`sl_pk_…`), enter it under **Verse settings › Lyrics › Spicy Lyrics**. It has to belong to an approved Library app, or to a Website app that lists `https://www.deezer.com`. Never enter a server key (`sl_sk_…`) there.

- Click a line to jump to it.
- Double-click the source above the lyrics to copy the song's `/get-ttml` command.
- If lyrics are wrong or out of date, use **This song › Refetch lyrics**.

[docs/PRIVACY.md](docs/PRIVACY.md) explains what Verse sends, and to whom.

## More

- [Write a mod](docs/MODS.md)
- [Work on Verse](docs/DEVELOPMENT.md)
- [Report a security problem](SECURITY.md)

## License

[MIT](LICENSE). Code from others keeps its own license: see [THIRD-PARTY.md](THIRD-PARTY.md). Deezer, Spotify and other names belong to their owners.
