// Where Deezer's menus are, and the page styles that sort and place them.

import { MENU_GROUPS } from '../shared/menus.js'

export const CHEVRON = 'svg[data-testid=ChevronRightIcon]'
export const SHARE_LIST = 'ul:has(> li svg[data-testid=ShareIcon])'
export const isBackButton = (b) => !!b?.querySelector('svg[data-testid=ChevronLeftIcon]')

// Track menus (Track menus module): pinned at the mouse by pinMenu, and
// sorted like Spotify's with CSS order, matched by each item's icon so it
// works in every language and never moves Deezer's (React's) elements.
// The groups are in shared/menus.js; Android has the same. Two dividers (the list's
// ::before and ::after) separate the groups. With the lyrics module on,
// "Play with lyrics" is hidden, as it opens Deezer's old lyrics view.
const MENU_ICONS = {
  NotePlusIcon: 'playlist',
  Heart: 'favorite',
  Trash: 'remove', // from this playlist
  AddToQueueIcon: 'queue',
  PlayBeforeIcon: 'next',
  NoteBanIcon: 'ban',
  NoteWaveIcon: 'mix',
  HumansIcon: 'credits',
  Thumbtack: 'pin',
  ShareIcon: 'share',
  SmsIcon: 'report',
}
const orderOf = Object.fromEntries(
  MENU_GROUPS.flatMap((names, group) => names.map((name, i) => [name, group * 100 + i + 1])),
)
// The player bar's plus button opens the current song's menu. With this
// module on it is hidden: right-click the song title instead.
export const PLAYER_MENU_BUTTON =
  "#page_player [data-testid='add_to_playlist_button'] > button:has(svg[data-testid='PlusIcon'])"
const menuList = "html[data-verse-menu] .chakra-popover__content ul:has(> li svg[data-testid='ShareIcon'])"
// A menu whose submenus open beside it (see openFlyout).
const FLYOUTS = 'html[data-verse-menu] .chakra-popover__content > [data-verse-flyouts]'
// An album page's cover and three-dot button.
const ALBUM_HEAD = '#page_content section:has([data-testid=album-cover]):has([data-testid=toolbar])'
export const ALBUM_COVER = `${ALBUM_HEAD} [data-testid=album-cover]`
export const ALBUM_MENU_BUTTON = `${ALBUM_HEAD} [data-testid=toolbar] button[aria-haspopup=dialog]`
export const MENU_STYLES = `
  html[data-verse-menu] .chakra-popover__popper[data-verse-pinned] {
    transform: translate(var(--verse-menu-x), var(--verse-menu-y)) !important;
    inset: 0 auto auto 0 !important;
  }
  html[data-verse-menu] ${PLAYER_MENU_BUTTON} { display: none !important }
  ${menuList} { display: flex; flex-direction: column }
  ${menuList} > li { order: ${orderOf.other} }
  ${Object.entries(MENU_ICONS)
    .map(([icon, name]) => `${menuList} > li:has(svg[data-testid^='${icon}']) { order: ${orderOf[name]} }`)
    .join('\n')}
  ${menuList} > li[data-verse-item='playlist'] { order: ${orderOf.playlist} }
  ${menuList} > li[data-verse-item='download'] { order: ${orderOf.download} }
  ${menuList} > li[data-verse-item='details'] { order: ${orderOf.details} }
  ${menuList}:has(> li[data-verse-item='cover']) > li:has(svg[data-testid='EyeOutlinedIcon']) { display: none }
  html:not([data-verse-menu]) li[data-verse-item='cover'] { display: none }
  html[data-verse-menu] ${ALBUM_COVER} { cursor: zoom-in }
  html[data-verse-zooming] .chakra-popover__popper { opacity: 0 !important }
  ${menuList}::before, ${menuList}::after {
    content: ''; order: 100; height: 1px; margin: 6px 12px; background: var(--tempo-colors-divider-neutral-primary-default, #38373b);
  }
  ${menuList}::after { order: 200 }
  html[data-verse-lyrics]${menuList.slice(4)} > li:has(svg[data-testid='MicrophoneIcon']) { display: none }
  html[data-verse-menu] [data-verse-pinned] > .chakra-popover__content { outline: none !important }
  ${FLYOUTS} { overflow: visible !important }
  ${FLYOUTS} > :first-child { background: none !important }
  ${FLYOUTS} > div + div {
    position: absolute; inset: 0 auto auto 0 !important; width: 320px; height: auto; max-height: min(440px, 100vh - 16px);
    transform: none !important; transition: none !important; visibility: hidden; overflow: hidden;
    border-radius: 24px; box-shadow: var(--tempo-shadows-dark-lg, 0 10px 40px #0006);
    background: var(--tempo-colors-background-neutral-secondary-default, #141216);
  }
  ${FLYOUTS} > div + div:has(input) { height: min(var(--verse-fly-h, 440px), 440px, 100vh - 16px) }
  ${FLYOUTS} > div + div > button:has(svg[data-testid='ChevronLeftIcon']) { display: none }
  ${FLYOUTS} > div[data-verse-share] { width: 210px; padding: 8px 0 }
  ${FLYOUTS} > div[data-verse-open] {
    visibility: visible; left: var(--verse-fly-x) !important; top: var(--verse-fly-y) !important;
  }
  ${FLYOUTS}:not(:has(> :first-child li:hover)) li[data-verse-open] > button { background: var(--tempo-colors-background-neutral-secondary-hovered, #242326) }
`
