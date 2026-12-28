# Design

Verse's settings, dialogs, icons and menus should look as if Deezer made them. They follow Tempo, Deezer's design language. The Now Playing sidebar and the lyrics page have a look of their own, described at the end.

## Tokens

Colors, corner radii and text styles are named once, at the top of `src/verse.css`, and used by name everywhere below. `test/design.test.mjs` fails on a value written out anywhere else in that file.

- **Colors** point at Deezer's own variables (`--tempo-colors-…`), so Verse follows the theme in use, light or dark, and the App color setting. The value after each is Deezer's dark theme, in case Deezer renames one.
- **Radii:** 4, 8, 12, 16 and 24 px, or fully round.
- **Text:** Inter, which deezer.com loads. 22 px for a window's title, 16 px for a section, 15 px for text, 13 px for descriptions and 12 px for captions. Weight 450 is regular, 550 strong and 700 for titles.

Deezer's headline face is not used for titles here: it is made for page titles much larger than any in Verse.

## Rules

- The accent color is only for the main action and for things that are on.
- Text on the accent uses `--on-accent`, never a fixed white: the App color can be white or yellow.
- No glass, glow or gradients, and no headings in capitals.
- Groups are separated by a title and space, not by a line under every row.
- Keyboard focus is a solid 2 px outline.
- Warnings use `--error`.
- Dialogs grow with the window, up to twice their size (`--zoom`). Divide sizes in `vw` and `vh` by it.

## Icons

Icons are in `src/core/icons.js`: a 16 px shape in a box of 24, with straight ends and lines of 1.33 px, to match Deezer's beside them. They are drawn for Verse. Do not copy Deezer's icons, fonts or images into this repository.

## The sidebar and the lyrics page

Both are styled in `src/panel.css`, which loads after `verse.css`. They are always dark and share their fonts, so opening the lyrics page from the sidebar changes no text style. Change them together. The tests for tokens do not cover this file.

## Checking a change

`checks/design.cjs` saves pictures of the settings, Track details, the sidebar and the lyrics page, in dark and light, on the real deezer.com. Compare them with Deezer around them. It does not cover the upload window or the right-click menus.
