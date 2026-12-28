// A line of text at the bottom, such as how an upload is going.
import { h } from '../../shared/util.js'
import { root } from './shell.js'

const status = h('div', { id: 'upload', role: 'status', hidden: true })
root.append(status)
let hiding
/** Show `text`, for some seconds or until the next. */
export function say(text, seconds = 0) {
  clearTimeout(hiding)
  status.textContent = text
  status.hidden = !text
  if (seconds) hiding = setTimeout(() => say(''), seconds * 1000)
}
