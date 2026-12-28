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

On Linux with the system package, Verse makes a Deezer shortcut for your user and leaves the app itself alone. Elsewhere it keeps a backup of `app.asar` in `.verse-backups` and adds a startup hook to the original. On macOS it then signs the app again (`installer/mac.cjs`), after checking that Deezer's own signature is intact. It refuses Windows apps that check their archive.

`install.sh` and `install.ps1` download the release, and Node.js if needed, into a `verse-installer` folder in the user's data folder, and run `cli.cjs` from there. `npm pack && node checks/install.mjs` tests them. On a Mac, `node checks/mac.mjs /path/to/Deezer.app` tries a copy of the real app. The release also works with `npm install --global`, which adds a `verse` command.

## Provider names

`providers.json` names the distributors shown in Track details. Verse downloads it from this repository at startup, so it has to stay where it is, and never uploads your own names. `npm run providers:sync` copies those into a checkout.

## Spicy Lyrics keys

- Client keys (`sl_pk_…`) only go through the [client SDK](https://developers.spicylyrics.org/docs/sdk).
- Server keys (`sl_sk_…`) are for your own use on Linux. `app/spicy.cjs` reads one from KWallet, and it never reaches the page.
- Release builds include the client key from the `SPICY_LIBRARY_KEY` Actions secret. Anyone can read it in the download, so never put a server key there.

## Release

Set the version in `package.json`, `install.sh` and `install.ps1`, then push a tag such as `v0.6.0`. To rebuild a release, run its workflow again on the tag.
