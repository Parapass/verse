// Verse's own registrations with Last.fm and Discord. A release has them in
// src/library.json (configure.cjs). For other builds they can be in keys.json, beside the
// provider names: { "lastfm": { "key": "…", "secret": "…" }, "discord": "…" }.
const fs = require('node:fs')
const path = require('node:path')
const { configDir } = require('./paths.cjs')

/** Only what looks like one: { lastfm: { key, secret } | null, discord: ID | '' }. */
function clean({ lastfm, discord } = {}) {
  const hex = (value) => typeof value === 'string' && /^[a-f0-9]{32}$/i.test(value)
  return {
    lastfm: hex(lastfm?.key) && hex(lastfm?.secret) ? { key: lastfm.key, secret: lastfm.secret } : null,
    discord: /^\d{17,20}$/.test(discord) ? String(discord) : '',
  }
}

function read(file) {
  try {
    return clean(JSON.parse(fs.readFileSync(file, 'utf8')))
  } catch {
    return clean()
  }
}

module.exports = function keys(
  files = [path.join(configDir(), 'keys.json'), path.join(__dirname, '../src/library.json')],
) {
  const [own, built] = files.map(read)
  return { lastfm: own.lastfm || built.lastfm, discord: own.discord || built.discord }
}
module.exports.clean = clean
