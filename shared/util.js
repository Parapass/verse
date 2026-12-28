// Small helpers both apps use. Files in shared/ belong to desktop and Android
// alike: change them in Parapass/verse only (see shared/README.md).

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
export const finite = (list) => list.filter(Number.isFinite)

/** Create an element. Props are assigned as properties, except `class`,
 *  `dataset`, `role` and `aria-*`/`data-*`. Children are elements or text. */
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value
    else if (key === 'dataset') Object.assign(node.dataset, value)
    else if (/^(aria-|data-|role$)/.test(key)) node.setAttribute(key, value)
    else node[key] = value
  }
  node.append(...children)
  return node
}

export function addButton(parent, label, onclick) {
  const button = h('button', { type: 'button', textContent: label, onclick })
  parent.append(button)
  return button
}

/** JSON from localStorage, or `fallback` when missing or corrupt. */
export function stored(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}
