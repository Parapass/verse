// Puts Verse's own keys into a build, from the environment: SPICY_LIBRARY_KEY,
// LASTFM_API_KEY with LASTFM_SECRET, and DISCORD_APP_ID. Whoever has the build can read
// them, so of Spicy Lyrics only a publishable key may be there.
const fs = require('node:fs')
const path = require('node:path')
const { clean } = require('./keys.cjs')

const config = path.join(__dirname, '../src/library.json')

function validate(key) {
  if (typeof key !== 'string' || (key !== '' && !/^sl_pk_[a-zA-Z0-9_-]{20,80}$/.test(key))) {
    throw Error('Expected a publishable Spicy Lyrics client key. Never supply a server key.')
  }
  return key
}

if (require.main === module) {
  const { SPICY_LIBRARY_KEY, LASTFM_API_KEY, LASTFM_SECRET, DISCORD_APP_ID } = process.env
  const needed = process.argv.includes('--require-key')
  const built = JSON.parse(fs.readFileSync(config, 'utf8'))

  if (SPICY_LIBRARY_KEY !== undefined) {
    if (!SPICY_LIBRARY_KEY.trim() && needed) throw Error('Set SPICY_LIBRARY_KEY before packaging.')
    built.key = validate(SPICY_LIBRARY_KEY.trim())
  }
  if (LASTFM_API_KEY?.trim()) {
    built.lastfm = clean({ lastfm: { key: LASTFM_API_KEY.trim(), secret: LASTFM_SECRET?.trim() } }).lastfm
    if (!built.lastfm) throw Error('LASTFM_API_KEY and LASTFM_SECRET are 32 characters each.')
  }
  if (DISCORD_APP_ID?.trim()) {
    built.discord = clean({ discord: DISCORD_APP_ID.trim() }).discord
    if (!built.discord) throw Error('DISCORD_APP_ID is a number of 17 to 20 digits.')
  }
  fs.writeFileSync(config, JSON.stringify(built) + '\n')

  const key = validate(built.key)
  if (!key && needed) throw Error('Missing Library key.')

  console.log(key ? 'Library client configured' : 'No Library key configured (preview mode)')
  console.log('Last.fm:', built.lastfm ? 'yes' : 'no', '- Discord:', built.discord ? 'yes' : 'no')
}

module.exports = validate
