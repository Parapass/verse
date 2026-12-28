// Bundles src/ and shared/ into dist/verse.js, the script Deezer's page gets.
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
