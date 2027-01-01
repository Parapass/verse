// Run in a temporary Electron profile: a right click in a text field of Verse's
// own shadow root opens a menu, and its Paste goes to that page.
const { app, BrowserWindow, Menu } = require('electron')
const assert = require('node:assert/strict')

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

app.whenReady().then(async () => {
  const menus = []
  const build = Menu.buildFromTemplate
  Menu.buildFromTemplate = (template) => ({ popup: () => menus.push(template) })
  try {
    // Not shown, so that it takes no clicks or keys from whoever is at the computer.
    const win = new BrowserWindow({ show: false, width: 600, height: 400 })
    const contents = win.webContents
    require('../app/fieldmenu.cjs').attach(contents)
    await contents.loadURL('data:text/html,<body style="margin:0"><div id="host"></div>')
    await contents.executeJavaScript(`{
      const root = host.attachShadow({ mode: 'open' })
      root.innerHTML = '<input style="position:fixed;left:0;top:0;width:300px;height:40px">'
      root.querySelector('input').focus()
    }`)
    await wait(300)
    const rightClick = async (x, y) => {
      for (const type of ['mouseDown', 'mouseUp'])
        contents.sendInputEvent({ type, x, y, button: 'right', clickCount: 1 })
      await wait(400)
    }

    await rightClick(50, 200)
    assert.equal(menus.length, 0, 'none outside a field')
    await rightClick(50, 20)
    assert.equal(menus.length, 1, 'one in a field')
    assert.deepEqual(menus[0].map((item) => item.label).filter(Boolean), ['Cut', 'Copy', 'Paste', 'Select all'])

    let pasted = 0
    contents.paste = () => pasted++
    menus[0].find((item) => item.label === 'Paste').click()
    assert.equal(pasted, 1, 'Paste pastes into that page')
    console.log('Field menu: passed')
    app.exit(0)
  } catch (error) {
    console.error(error)
    app.exit(1)
  } finally {
    Menu.buildFromTemplate = build
  }
})
