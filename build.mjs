// Bundles src/ and shared/ into dist/verse.js, the script Deezer's page gets.
import { readFileSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'

await build({
  entryPoints: ['src/main.js'],
  outfile: 'dist/verse.js',
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  charset: 'utf8',
  legalComments: 'none',
  logLevel: 'warning',
})

// The lookup for the main process (spicy.cjs).
await build({
  entryPoints: ['shared/spicy.js'],
  outfile: 'dist/spicy.cjs',
  bundle: true,
  format: 'cjs',
  platform: 'node',
})

// Which version this is, for the Update button (app/update.cjs).
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
writeFileSync('dist/version.json', JSON.stringify({ version }))
