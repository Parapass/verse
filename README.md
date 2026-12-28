# Verse for Deezer

> Verse is unofficial. It is not made, endorsed or supported by Deezer, Spicy Lyrics or Spotify. It changes how the Deezer app you installed yourself looks and works, so use it at your own risk.

Verse is a command-line installer for an existing Deezer Desktop installation. Open **Deezer** from your usual shortcut after installation. No second desktop app or bundled Electron runtime is required.

## Install

Install Node.js 22 or later with npm. Download the `.tgz` file from the newest [release](https://github.com/Parapass/verse/releases) and run these commands in the folder it is in. Fully quit Deezer, including its tray process, before applying changes.

```sh
npm install --global --ignore-scripts ./verse-deezer-cli-0.6.0.tgz
verse status
verse install
```

From a trusted source checkout you can instead run `npm ci --ignore-scripts`, `npm run build` and `node cli.cjs install`. Use a user-writable npm prefix. Avoid running the CLI as root.

| Command         | Result                                                                       |
| --------------- | ---------------------------------------------------------------------------- |
| verse status    | Detect Deezer and report installation state                                  |
| verse install   | Apply the installed CLI version                                              |
| verse update    | Reapply the local payload after installing a newer CLI package               |
| verse repair    | Reapply the mod after a Deezer update                                        |
| verse uninstall | Disable the shortcut override or restore the exact matching original archive |

For a nonstandard location append `--archive "/absolute/path/to/app.asar"`. Only point this at a trusted Deezer installation. After removing the mod, remove the command with `npm uninstall --global verse-deezer-cli`. Local lyrics, preferences, provider names and backups are retained.

## Compatibility

- **Linux** on the Arch-style system package uses the Electron command from /usr/bin/deezer-desktop, the installed /usr/share/deezer/app.asar and a per-user Deezer shortcut. The system launcher stays intact. Starting the system binary directly skips Verse. An existing personal X-Verse shortcut is preserved, including its custom integrations. Uninstall parks that shortcut and install restores it. To switch from the parked version to the shared build use update.
- **Windows** checks per-user Programs and Program Files for Deezer or deezer-desktop. Store packages are unsupported.
- **macOS** checks Applications and ~/Applications. Signed app bundles are unsupported. The CLI refuses detected code signatures and archive integrity requirements.
- **Archive mode** for other layouts requires a writable, unsealed Electron installation with a CommonJS build/main.js. The CLI backs up app.asar under .verse-backups beside it, adds a startup hook to a staged copy and swaps it into place. It leaves the original executable, profile and unpacked files in place. Detection cannot guarantee runtime compatibility. If playback or launch fails, quit Deezer and run verse uninstall. If the original archive cannot be verified, reinstall Deezer from its distributor.

Linux installation and archive round trips have been tested locally. Windows and macOS playback remain unverified. The CLI does not modify signing or integrity settings. Sandboxed Flatpak and Snap packages are unsupported.

## Settings and modules

Open **Verse settings** from the gear in Deezer's top bar, between notifications and your profile. It has five pages: Lyrics (text, timing, Spicy Lyrics), Appearance (app color, app icon, background, cover and sidebar), This song (offset and TTML import), Tweaks and Modules. Pages for disabled modules are hidden. Module changes take effect immediately and persist in the current Deezer profile.

- **Now Playing** is the sidebar. It stays open while this is on; turn it off here to get its space back.
- **Spicy Lyrics** controls the expanded view, the sidebar lyric card and the background behind them. Turning it off restores Deezer’s lyrics controls and stops Verse lookups.
- **Track menus** opens a track's own menu at the mouse when you right-click it in any tracklist, sorted like Spotify's, with a Track details item. The player's plus button is hidden while this is on. Hold Shift for the normal context menu. On an album page, the album's own three-dot menu gets Copy cover, which copies the link to the cover as a 1000×1000 PNG; click the cover itself to zoom. Items with an arrow open their submenu beside the menu on hover: Add to playlist, See song credits, and Share with Copy link to song and Embed track (click Share itself for Deezer's dialog). With the keyboard, Right opens a submenu and Left closes it.
- **Tweaks** is for the small things. Each has its own switch on the Tweaks page; this one turns them all off together:
  - **Track details** shows provider, label, ISRC, UPC and the stream timestamp of unreleased tracks, with the release date beside the artist. Open it from any track's menu, or with the circled i in the player bar when Track menus is off.
  - **M4A uploads** lets Deezer's own upload button under My MP3s take M4A files as well as MP3. Deezer only takes MP3, so Verse first turns each M4A file into a 320 kbps MP3 on your computer, with its title, artist, album and cover, and then gives it to Deezer's own uploader. When a file, M4A or MP3, doesn't name its artist, Verse asks for the title and artist first and puts them in the uploaded copy; your own file is not changed. While an uploaded song plays, Verse also makes sure the desktop app passes its artist on, so scrobblers see it. Deezer's limits stay: 200 MB per file and 2,000 songs. Files over an hour, Apple Lossless files and copy-protected files don't work. The MP3 encoder is [lamejs](https://www.npmjs.com/package/@breezystack/lamejs) (LGPL-3.0).
  - **Covers for local songs** adds **Add cover…** to the menu of your own uploaded songs. Choose a picture, or the MP3 or M4A file itself if it has a cover inside. Deezer doesn't keep covers for uploads, so Verse keeps them on this device only, and shows them in tracklists, the player bar, Now Playing and your system's media controls. Songs you upload while this is on get the cover from their file by themselves.
  - **Direct share links** makes Share copy `https://www.deezer.com/track/…` (or album, playlist, artist and so on) instead of a link.deezer.com short link.
  - **Copyright symbols** starts the copyright lines at the end of an album page with © (the release and its artwork) or ℗ (the recording), also when the label left the symbol out. A line the label never sent stays empty.
  - **Real release dates** shows when an album came out itself instead of Deezer's original release date. On album pages and album cards, such as Recently played, that is the digital release date, or else the physical one. For an old album this can be the day Deezer received it. In the album lists of artist pages, only deluxe and other later versions change, and move to their own date; the original keeps its place. Verse remembers the dates on this device.
  - **New releases right away** checks the artists you follow every minute from midnight on the Line Islands (10:00 UTC), and from midnight and noon in New York, for 75 minutes each, and at least every three hours besides, while Deezer is open. What is new appears in Deezer's notifications. The first time it sees an artist, only albums of the last seven days count as new. Deezer hides albums until they are out in your account's country, so Verse asks with your account and cannot show them sooner.
  - **Heart next to the time** moves the heart of songs in tracklists beside their length, which leaves more room for titles. While Track menus is on it also hides the three dots, as a right-click opens the same menu. They still show when reached with the keyboard.
  - **More top tracks** shows five songs under Top tracks on artist pages, where Deezer shows four, and up to ten with **Show more**. After switching it, open the page again.
  - **Compact tracklists** (off by default) makes the rows of albums, playlists and other tracklists lower and leaves out the covers, to fit more songs. The play button that was on the cover takes the place of the number when you point at a row.
  - **Player scrollbar** makes the page's scrollbar stop above the player bar.

### Community mods

Verse can load mods made by other people: put a `.js` file in the mods folder (`~/.config/Verse/mods` on Linux), restart Deezer and turn it on under Verse settings › Modules. A mod can do anything you can do on Deezer, so only use ones you trust. [docs/MODS.md](docs/MODS.md) has the folders for other systems and explains how to write one.

### Finish lines early

Under Lyrics › Text, **Font** picks the lyrics typeface: Inter (default), Deezer and Deezer Headline (Deezer's own fonts, loaded by deezer.com), System, Serif or Mono. Under This song, type the song offset or nudge it with the −100, −10, +10 and +100 buttons (hold one to repeat).

Under Lyrics › Text, **Finish lines early** (default 100 ms) ends each whole line slightly before its synced end, like Apple Music: the line finishes filling and moves on a moment early, however many words it has. Words keep their synced timing; only the end of the line speeds up (the last stretch, twice the setting long, is compressed) so it completes at the early end. Lines never lose more than a third of their length, and interlude dots keep their timing. Set it to 0 ms for exact timing.

That leaves some lines out: short ones finish less early, and vocals that are over before the rest of their line don't at all. **Finish every line early** (off by default, shown unless the setting is 0 ms) gives every line the full time, down to a tenth of a second, and lets the lead and each background vocal finish early on their own.

### Click a line to seek

Clicking a line lands on its start. In lossless (FLAC) playback, Deezer labels the audio after a seek with the time asked for rather than its real time, which can leave it up to a few tenths of a second off. Verse reads each audio frame's real position and corrects the highlighting for it.

### Background vocal formatting

Under Lyrics › Text, **Background vocal formatting** (on by default) moves the bracketed parts of a line into the smaller background vocals under it, without the brackets and with their own word timing. Several parts share one line in the order they are sung, joined by a comma unless the one before ends in its own mark: "Too many flows (yeah), like the '80s (say what?)" becomes "Too many flows, like the '80s" over "Yeah, say what?". Lines that already have background vocals, lines that are only brackets and brackets inside a word, like "girl(s)", stay as they are. Brackets that wrap a whole background vocal in a TTML file, as Apple writes them, are always dropped, including several in a row such as "(wa,) (wa)". It also starts background vocals with a capital letter in line syncs from Apple Music and Deezer; word syncs, community syncs and local TTML keep theirs as written. The switch applies immediately.

A line can have several background parts, each sung at its own time. As in Spicy Lyrics and Apple Music, each part (an `x-bg` span in TTML, or a Background group from Spicy) gets its own row under the line, with its own syllable timing. TTML imported before this change shows them merged into one row until it is imported again.

### App color

Under Appearance › App color, pick the color of Deezer's play button, highlights and links, from the same colors as the app icon. It replaces the accent color chosen in Deezer's own settings, which Original brings back. Symbols on the color turn black or white, whichever is readable. The change is immediate.

### App icon (Linux)

Under Appearance › App icon, pick the colour of the Deezer heart in the taskbar and tray: Purple (the default), Emerald, Crimson, Scarlet, Soundflare, Turquoise, Azure, Iris, Citrine, White, Yellow, Orange, Red, Pink, Blue, Mint, Lavender or Gold, all without a background. Original brings back Deezer's own icon. Verse draws the icons (icon.cjs) into `~/.local/share/icons` as `verseheart-<colour>` and points the Verse shortcut at them. The names share nothing with `deezer` because icon themes such as Papirus otherwise substitute their own Deezer icon (KDE falls back from `deezer-verse-green` to the theme's `deezer`). The tray changes immediately; the taskbar follows once KDE reloads the shortcut, or at the next start. Update keeps your colour and uninstall removes the icons. The page only reports a colour name from a fixed list; the main process validates it before drawing anything.

## Lyrics and provider names

Use Lyrics or Now Playing for synced lyrics, per-song offsets, local TTML, and display controls. Enter the client key of your approved Spicy Lyrics app under Lyrics › Spicy Lyrics, or use This song → Import local TTML. Release builds take a publishable client key from the SPICY_LIBRARY_KEY Actions secret. Anyone can read that key in the finished download, so never use a server key.

Imported TTML keeps its translations, both inline ones and Apple's (in the file's head, matched to lines by `itunes:key`, as lrc.red serves them). Verse picks the translation in your system language, otherwise the first. Files imported before this change need to be imported again for their translations to show.

If Spicy Lyrics has no sync for a song, Verse shows Deezer's own synced lyrics when there are any, word by word for the songs Deezer has word timing for. It asks for them as a signed-out visitor, with only the song's ID, so your account isn't used. The same goes when there is no Spicy Lyrics key. It also steps in when Spicy Lyrics is unavailable, so its errors stay out of sight: after 4 seconds without an answer Deezer's lyrics show in the meantime, and after a failure Verse leaves Spicy Lyrics alone for a minute. Such stand-ins aren't kept, so the better sync is back the next time the song plays. A rejected key is only mentioned when Deezer has no lyrics either.

Lyrics are kept on this device for up to 500 songs, so a song heard again shows them without asking anyone. Syncs from Spicy Lyrics are deleted 30 days after they were last received, as its terms ask. After 14 days Verse still shows the saved lyrics straight away and looks for a new or better sync in the background; they change only when it finds something different. Lyrics found without a Spicy Lyrics key are looked up again once there is one. **This song › Refetch lyrics** looks right away, and **Lyrics › Saved lyrics › Delete all saved lyrics** empties the whole cache. Imported TTML is separate and never expires.

Translations come from [lrc.red](https://lrc.red), which serves Apple Music's by the song's ISRC. When it has none in your system language, Verse uses Deezer's own translation if there is one, also as a signed-out visitor. Deezer translates to your system language where it can, otherwise to English. Lyrics that come from Deezer use Deezer's translation first. Verse matches them to the lines by their text, also where the two services split lines differently, or else by when the line starts, and also takes the songwriters from lrc.red when Spicy has none. The only thing sent to lrc.red is the song's ISRC; Deezer gets the song's ID and your language. As lrc.red asks, Verse also tells it who is asking (`CLIENT_ID` in `shared/translations.js`) and credits it, with a link, at the end of the lyrics that use its data. Under Lyrics settings, Show translations turns all of them off, and Use Deezer’s translations only Deezer's.

Double-click the lyrics' source (such as Apple Music) at the top of the expanded view or the sidebar's lyrics card to copy `/get-ttml id:<Spotify ID>` for the song. It briefly shows Copied!. Hover over it to see the ID. It works for Deezer's lyrics too, when Spicy Lyrics knows the song. Local TTML has no Spotify ID, so there is nothing to copy.

In the expanded view, the upload arrow at the top right imports a TTML file for the current song (the same as This song › Import local TTML). The lyrics end with a **Written by** line listing the songwriters, from the TTML file's `<songwriters>` (as Apple writes them) or from Spicy Lyrics, so you can check that a TTML file credits them. Files imported before this change need to be imported again to show their songwriters. The sliders button beside it opens Verse settings without leaving the lyrics.

Verse downloads providers.json from this repository once at startup. Offline, Verse uses the last valid providers.shared.json or bundled list. Track details edits override shared names. Deezer-supplied names take priority. The shared installer never uploads your edits.

Local providers.json is stored under Verse in XDG_CONFIG_HOME (normally ~/.config), macOS Application Support or Windows APPDATA. Maintainers can merge local names into a checkout with `npm run providers:sync` and review the diff before committing.

## Spicy Lyrics' SDK

Client keys (`sl_pk_...`) only go through the [client SDK](https://developers.spicylyrics.org/docs/sdk), never to `/v1`. The app must be approved as a **Library**, or as a **Website** with `https://www.deezer.com` in its list of sites. The SDK is loaded from Spicy Lyrics' CDN, so it is always the current one. It checks once that a person is listening; if that needs a click, its box shows over the lyrics. What it sends, and to whom, is in [docs/PRIVACY.md](docs/PRIVACY.md), which its terms require.

## A Spicy Lyrics server key (Linux)

If the original Linux mod's **Verse Key Setup** saved your own `sl_sk_` key in KWallet, Verse uses it. The key is read and used in the main process only (`spicy.cjs`); the page gets the lyrics, never the key. Never enter a server key in Verse settings, which only takes publishable `sl_pk_` keys. A publishable key saved there is used first.

## Development

Run `npm ci --ignore-scripts`, `npm test`, `npm run lint` and `npm pack`.

- `src/` has one file per feature: `lyrics.js`, `customization.js`, `sidebar.js`, `menus.js` and so on. `src/main.js` loads them all, and `src/core/` holds what they share. To add a feature, add a file, import it in `src/main.js` and give it a switch in `src/core/module-flags.js`.
- `shared/` is the code Verse for Android uses too. See [shared/README.md](shared/README.md) before changing it.
- `npm run build` bundles both into `dist/verse.js`, which is what gets installed. Testing and packing build it first.
- `checks/*.cjs` run Verse in a real Electron window: `electron --user-data-dir=$(mktemp -d) checks/mods.cjs`.

CI exercises the installer against disposable archives on Linux, macOS and Windows. Provider-only commits skip packaging.

## License

[MIT](LICENSE). Code from others that Verse includes keeps its own license: see [THIRD-PARTY.md](THIRD-PARTY.md). Deezer, Spotify and other names belong to their owners.
