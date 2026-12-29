// Hands the page's port for sound to exclusive.cjs, and nothing else.
const { ipcRenderer } = require('electron')

if (location.origin === 'https://www.deezer.com' && window === window.top) {
  window.addEventListener('message', ({ data, origin, ports, source }) => {
    if (source !== window || origin !== location.origin || data !== 'verse-exclusive' || !ports[0]) return
    ipcRenderer.postMessage('verse-exclusive', null, [ports[0]])
  })
}
