// Verse's own icons, drawn to go with Deezer's in its bars: a 16 px shape in a
// box of 24, with straight ends and lines of 1.33 px (docs/DESIGN.md).
const ICON_PATHS = {
  info: 'M12 4.67c4.8 0 7.33 2.53 7.33 7.33S16.8 19.33 12 19.33 4.67 16.8 4.67 12 7.2 4.67 12 4.67zM12 11v5M12 7.7v1.5',
  close: 'M6 6l12 12M6 18L18 6',
  lyrics:
    'M12 4.67c-2 0-3 1.3-3 4.2s1 4.3 3 4.3 3-1.4 3-4.3-1-4.2-3-4.2zM6 9c0 4.7 1.9 7 6 7s6-2.3 6-7M12 16v3.33M8 19.33h8',
  download: 'M12 4v11M7 10.2l5 5 5-5M4.67 19.33h14.67',
  folder: 'M4.67 6h5l2 2.33h7.67v10H4.67z',
  settings:
    'M10.71 4.51L13.29 4.51L13.52 6.3L14.96 6.9L16.39 5.79L18.21 7.61L17.1 9.04L17.7 10.48L19.49 10.71L19.49 13.29L17.7 13.52L17.1 14.96L18.21 16.39L16.39 18.21L14.96 17.1L13.52 17.7L13.29 19.49L10.71 19.49L10.48 17.7L9.04 17.1L7.61 18.21L5.79 16.39L6.9 14.96L6.3 13.52L4.51 13.29L4.51 10.71L6.3 10.48L6.9 9.04L5.79 7.61L7.61 5.79L9.04 6.9L10.48 6.3zM12 9.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 1 0 0-4.8z',
  expand: 'M9.5 4.67H4.67V9.5M14.5 4.67h4.83V9.5M4.67 14.5v4.83H9.5M19.33 14.5v4.83H14.5',
  import: 'M12 15.7v-11M7 9.7l5-5 5 5M4.67 19.33h14.67',
  remove: 'M4.67 7h14.67M9.33 7V4.67h5.34V7M6.67 7l.8 12.33h9.06L17.33 7M10.33 10.5V16M13.67 10.5V16',
  image: 'M4.67 4.67h14.66v14.66H4.67zM4.67 16.5l4-4 3 3 3.5-4.5 4.16 4.5M9 8.3v1.4',
  star: 'M12 4.1L14.06 9.17L19.51 9.56L15.33 13.08L16.64 18.39L12 15.5L7.36 18.39L8.67 13.08L4.49 9.56L9.94 9.17z',
  copy: 'M9 9h10.33v10.33H9zM15 9V4.67H4.67V15H9',
  pencil: 'M4.9 19.1l1-4L16 5l3 3L8.9 18.1zM13.7 7.3l3 3',
  update: 'M19.33 12a7.33 7.33 0 0 1-13.4 4.1M4.67 12a7.33 7.33 0 0 1 13.4-4.1M18.33 4.3v3.9h-3.9M5.67 19.7v-3.9h3.9',
  share: 'M13.5 4.67h5.83v5.83M19.33 4.67L11 13M10 6H4.67v13.33H18V14',
}
export const icon = (name) =>
  `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.33"><path d="${ICON_PATHS[name] || ICON_PATHS.star}"/></svg>`
export const iconButton = (id, label) =>
  `<button id="${id}" title="${label}" aria-label="${label}">${icon(id === 'refetch' ? 'update' : id)}</button>`
