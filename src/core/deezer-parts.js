// Parts of Deezer's own code. They are found by what is in them, since their
// names change with every version.
let load = null

/** What the first part that contains `text` and that `fits` accepts exports, or
 *  undefined, for instance while Deezer is still loading. */
export function findPart(text, fits) {
  if (!load) window.webpackJsonpDeezer?.push([[Symbol('verse')], {}, (require) => (load = require)])
  if (!load?.m) return undefined
  for (const id of Object.keys(load.m)) {
    if (!String(load.m[id]).includes(text)) continue
    const part = load(id)
    if (fits(part)) return part
  }
}
