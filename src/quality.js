// The format of the playing song in the player bar (tweak `quality`), such as
// "FLAC, 24-bit / 96 kHz". player.js puts it beside the lyrics button.
import { h } from '../shared/util.js'
import { enabled } from './core/modules.js'
import { currentFormat, formatLabel } from './stream-format.js'

export const qualityLabel = h('span', { title: 'Quality of the playing song' })
qualityLabel.dataset.verseQuality = ''

/** Bring it up to date. Returns whether there is anything to show. */
export function updateQuality() {
  const format = enabled.quality && currentFormat()
  if (!format) return false
  const text = formatLabel(format)
  if (qualityLabel.textContent !== text) qualityLabel.textContent = text
  return true
}
