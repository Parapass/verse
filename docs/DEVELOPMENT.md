# Development

```sh
npm ci --ignore-scripts
npm test
npm run lint
node cli.cjs install    # after npm run build
```

## Where things are

- `src/`: the page, one file per feature, loaded by `src/main.js`. `src/core/` holds what they share. Switches are in `src/core/module-flags.js`.
- `shared/`: code that Verse for Android uses too. Read [its README](../shared/README.md) before changing it.
- `app/`: what runs in Deezer's main process, started by `app/boot.cjs`.
- `cli.cjs`: the installer. `installer/` holds its part for Mac.
- `checks/`: checks in a real Electron window, such as `electron --user-data-dir=$(mktemp -d) checks/mods.cjs`.

`npm run build` bundles `src/` and `shared/` into `dist/`. See [DESIGN.md](DESIGN.md) for how things should look.

## How it installs

On Linux with the system package, Verse makes a Deezer shortcut for your user and leaves the app itself alone. Elsewhere it keeps a backup of `app.asar` in `.verse-backups` and adds a startup hook to the original. On macOS it then signs the app again (`installer/mac.cjs`), after checking that Deezer's own signature is intact. It refuses Windows apps whose maker turned on Electron's check of their archive, which Deezer's hasn't.

`install.sh` and `install.ps1` download the release, and Node.js if needed, into a `verse-installer` folder in the user's data folder, and run `cli.cjs` from there. `npm pack && node checks/install.mjs` tests them. On a Mac, `node checks/mac.mjs /path/to/Deezer.app` tries a copy of the real app. The release also works with `npm install --global`, which adds a `verse` command.

## How it updates

`app/update.cjs` asks GitHub for the latest release. The Update button downloads its package, checks it against the SHA-256 GitHub has for it, starts the `installer/apply.cjs` in it and closes Deezer. That installs the new version and opens Deezer again, with Deezer's own Electron as Node.js. If it fails, Deezer opens with the version there was, which tells why.

Installed versions call `installer/apply.cjs` of releases to come, so keep what it takes. `npm pack && node checks/update.mjs /path/to/Deezer.app` (or the folder of `Deezer.exe`) tries it on a copy of the real app.

## Provider names

`providers.json` names the distributors shown in Track details. Verse downloads it from this repository at startup, so it has to stay where it is, and never uploads your own names. `npm run providers:sync` copies those into a checkout.

## Spicy Lyrics keys

- Client keys (`sl_pk_…`) only go through the [client SDK](https://developers.spicylyrics.org/docs/sdk).
- Server keys (`sl_sk_…`) are for your own use on Linux. `app/spicy.cjs` reads one from KWallet, and it never reaches the page.
- Release builds include the client key from the `SPICY_LIBRARY_KEY` Actions secret. Anyone can read it in the download, so never put a server key there.

## Last.fm and Discord

Verse needs a registration of its own with both. Releases take them from the Actions secrets `LASTFM_API_KEY` and `LASTFM_SECRET` ([create an API account](https://www.last.fm/api/account/create)) and the Actions variable `DISCORD_APP_ID` ([create an application](https://discord.com/developers/applications); its name is what follows "Listening to"). Anyone can read them in the download. For your own builds, put them in `keys.json` in Verse's settings folder:

```json
{ "lastfm": { "key": "…", "secret": "…" }, "discord": "…" }
```

scrobble.now needs none. Without the others, their settings say so.

## Release

Set the version in `package.json`, `install.sh` and `install.ps1`, then push a tag such as `v0.6.0`. To rebuild a release, run its workflow again on the tag.
