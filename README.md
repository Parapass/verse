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

| Tweak                   | What it does                                                                  |
| ----------------------- | ----------------------------------------------------------------------------- |
| Sound quality           | Shows the playing song's format in the player bar, like FLAC, 24-bit / 96 kHz |
| Exclusive lossless      | Linux: unchanged sound, with your sound device to itself (off by default)     |
| Track details           | Shows the label, ISRC, UPC and release date                                   |
| Heart next to the time  | Moves the heart in tracklists to make room for titles                         |
| Compact tracklists      | Fits more songs on the screen (off by default)                                |
| Real release dates      | Shows an album's own release date, not the original one                       |
| New releases right away | Checks for new music from artists you follow more often                       |
| Local songs             | Uploads M4A files, and adds covers to your songs on this device               |
| Profile extras          | Your plan and country on your profile, a new picture, and links to profiles   |
| Listening time          | Shows tracks and minutes on your profile, for all time or a shorter period    |
| Scrobbling              | Adds what you play to Last.fm and scrobble.now. Off until you turn it on      |
| Discord status          | Shows friends the playing song, with cover and time. Off until you turn it on |
| Small improvements      | More top tracks, direct share links, © and ℗ symbols, and a shorter scrollbar |

## Install

You need the Deezer desktop app. Quit it completely, also from the tray, and run one line.

**Linux and macOS**, in a terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/Parapass/verse/main/install.sh | sh
```

**Windows**, in PowerShell:

```powershell
irm https://raw.githubusercontent.com/Parapass/verse/main/install.ps1 | iex
```

Then open Deezer as usual. The gear in the top bar opens Verse settings.

When there is a new version, an **Update** button shows beside the gear. It installs the new version and restarts Deezer. Versions up to 0.7.2 don't have it: run the same line again to update those, or to put Verse back after a Deezer update. The scripts ([Linux and macOS](install.sh), [Windows](install.ps1)) use your Node.js 22 or later, or download a copy just for Verse.

### Uninstall

Quit Deezer first. On Linux and macOS:

```sh
curl -fsSL https://raw.githubusercontent.com/Parapass/verse/main/install.sh | sh -s uninstall
```

On Windows:

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/Parapass/verse/main/install.ps1))) uninstall
```

### Supported systems

- **Linux:** tested with the Arch-style system package. Flatpak and Snap don't work.
- **Windows:** not yet tested in the real app. The Microsoft Store version doesn't work.
- **macOS:** Verse replaces Deezer's signature with one made on your Mac, since macOS won't open a changed app without one. Uninstalling puts Deezer's own back. If macOS blocks the change, allow your terminal under **System Settings › Privacy & Security › App Management**.

If Deezer isn't found, end the line for Linux and macOS with `| sh -s install --archive /path/to/app.asar`.

If Deezer doesn't start or play, quit it and uninstall Verse.

## Lyrics

Lyrics come from [Spicy Lyrics](https://spicylyrics.org), or from Apple Music (through [lrc.red](https://lrc.red)) or Deezer when Spicy Lyrics has none. You can change that order, or turn sources off, under **Verse settings › Lyrics › Source order**. Translations come from [lrc.red](https://lrc.red) or Deezer.

To use your own Spicy Lyrics client key (`sl_pk_…`), enter it under **Verse settings › Lyrics › Source order**. It has to belong to an approved Library app, or to a Website app that lists `https://www.deezer.com`. Never enter a server key (`sl_sk_…`) there.

- Click a line to jump to it.
- When only the text of a song is available, Verse shows it marked **Not synced**. It doesn't follow the song, so you scroll it yourself.
- Double-click the source above the lyrics to copy the song's `/get-ttml` command.
- If lyrics are wrong or out of date, use **Refetch lyrics**: open the full lyrics view and point at the upload arrow at the top right. If the song uses a TTML file you imported, a bin slides out there instead: it removes the file and refetches the lyrics.

[docs/PRIVACY.md](docs/PRIVACY.md) explains what Verse sends, and to whom.

## Scrobbling and Discord

Both are under **Verse settings › Sharing**.

- **Scrobbling:** press **Connect** beside Last.fm or scrobble.now and allow Verse in your browser. A song counts once you've heard half of it, or four minutes, unless you choose otherwise. Plays made offline are sent later. If another app already scrobbles Deezer, such as Pano Scrobbler or Web Scrobbler, turn one of them off, or every play counts twice.
- **Discord status:** needs the Discord app open on the same computer. It disappears when you pause. Buttons on it open the song on Deezer and on Spotify, and each can be turned off. Choose whether "Listening to" is followed by the artist, the song or "Deezer".

## More

- [Write a mod](docs/MODS.md)
- [Work on Verse](docs/DEVELOPMENT.md)
- [Report a security problem](SECURITY.md)

## License

[MIT](LICENSE). Code from others keeps its own license: see [THIRD-PARTY.md](THIRD-PARTY.md). Deezer, Spotify and other names belong to their owners.
