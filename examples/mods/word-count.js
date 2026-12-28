// @name Word count
// @description Shows how many words a song's lyrics have, in a corner.

const badge = verse.h('div', { class: 'wordCount', hidden: true })
document.body.append(badge)
verse.onStop(() => badge.remove())
verse.pageStyle(`.wordCount {
  position: fixed; left: 12px; bottom: 92px; z-index: 5; padding: 4px 10px;
  border-radius: 12px; color: #fff; background: #000a; font: 12px system-ui;
}`)

verse.on('lyrics', ({ rows }) => {
  const words = rows.flatMap((row) => (row.text || '').split(/\s+/).filter(Boolean))
  badge.textContent = words.length + ' words'
  badge.hidden = !words.length
})
