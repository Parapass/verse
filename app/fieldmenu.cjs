// Deezer has no menu for a right click in a text field. This adds Copy and Paste.
const { Menu } = require('electron')

/** What the menu of a right click offers, from Electron's `context-menu` details. */
function items(contents, { isEditable, editFlags }) {
  if (!isEditable) return []
  return [
    { label: 'Copy', enabled: editFlags.canCopy, click: () => contents.copy() },
    { label: 'Paste', enabled: editFlags.canPaste, click: () => contents.paste() },
  ]
}

function attach(contents) {
  contents.on('context-menu', (_event, details) => {
    const template = items(contents, details)
    if (template.length) Menu.buildFromTemplate(template).popup()
  })
}

module.exports = { attach }
