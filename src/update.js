// The Update button, beside Verse settings in the top bar. app/update.cjs says
// when there is another version, and installs it.
import { h } from '../shared/util.js'
import { icon } from './core/icons.js'
import { say } from './core/notice.js'

const button = h('button', {
  type: 'button',
  title: 'Update Verse and restart Deezer',
  ariaLabel: 'Update Verse and restart Deezer',
  innerHTML: icon('update'),
  onclick() {
    asked = true
    button.disabled = true
    say('Updating Verse… Deezer restarts by itself.')
  },
})
button.style.cssText = 'display:inline-grid;place-items:center;width:32px;height:32px;margin:0 0 0 16px;padding:0'

let asked = false
let newer = false
/** Called every few seconds. Tells whether the button was pressed. */
window.verseUpdate = (next) => {
  newer = next
  const now = asked
  asked = false
  return now
}
window.verseUpdateFailed = (problem) => {
  button.disabled = false
  say(problem, 10)
}

/** Keep it before `settings`, whose looks it takes. */
export function placeUpdateButton(settings) {
  if (!newer || !settings.isConnected) return button.remove()
  if (button.className !== settings.className) button.className = settings.className
  if (settings.previousElementSibling !== button) settings.before(button)
}
