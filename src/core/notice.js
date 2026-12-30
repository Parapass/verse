// A line of text at the bottom, such as how an upload is going.
import { addButton, h } from '../../shared/util.js'
import { root } from './shell.js'

const status = h('div', { id: 'upload', role: 'status', hidden: true })
root.append(status)
let hiding
/** Show `text`, for some seconds or until the next. `action` adds a button to it:
 *  [label, what it does]. */
export function say(text, seconds = 0, action = null) {
  clearTimeout(hiding)
  status.textContent = text
  if (action) addButton(status, ...action).className = 'button'
  status.hidden = !text
  if (seconds) hiding = setTimeout(() => say(''), seconds * 1000)
}
