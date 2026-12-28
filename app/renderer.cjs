// The script Deezer's page gets: Kawarp, and Verse as bundled by build.mjs.
const fs = require('node:fs')
const path = require('node:path')

const scripts = ['vendor/kawarp.js', 'dist/verse.js']
const assets = ['src/library.json', 'src/verse.css', 'src/panel.css', ...scripts]

module.exports = function renderer() {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
  return `(()=>{
    if(location.origin!=='https://www.deezer.com'||window!==window.top||document.getElementById('verse-root')) return
    const LIBRARY_KEY=${JSON.stringify(require('./configure.cjs')(JSON.parse(read('src/library.json')).key))}
    const verseStyle=${JSON.stringify(read('src/verse.css') + read('src/panel.css'))}
    ${scripts.map(read).join('\n;\n')}
  })()`
}
/** What it needs at run time. cli.cjs installs exactly these files. */
module.exports.assets = assets
