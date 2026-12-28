// Only publishable Library keys may enter the distributable application.
const fs = require('node:fs')
const path = require('node:path')

const config = path.join(__dirname, '../src/library.json')

function validate(key) {
  if (typeof key !== 'string' || (key !== '' && !/^sl_pk_[a-zA-Z0-9_-]{20,80}$/.test(key))) {
    throw Error('Expected a publishable Spicy Lyrics client key. Never supply a server key.')
  }
  return key
}

if (require.main === module) {
  const value = process.env.SPICY_LIBRARY_KEY

  if (value !== undefined) {
    if (!value.trim() && process.argv.includes('--require-key')) {
      throw Error('Set SPICY_LIBRARY_KEY before packaging.')
    }
    fs.writeFileSync(config, JSON.stringify({ key: validate(value.trim()) }) + '\n')
  }

  const key = validate(JSON.parse(fs.readFileSync(config, 'utf8')).key)
  if (!key && process.argv.includes('--require-key')) throw Error('Missing Library key.')

  console.log(key ? 'Library client configured' : 'No Library key configured (preview mode)')
}

module.exports = validate
