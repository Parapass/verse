// Mostly to catch names a module uses without importing them.
import globals from 'globals'

const rules = {
  'no-undef': 'error',
  'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
  'no-redeclare': 'error',
  'no-const-assign': 'error',
  'no-import-assign': 'error',
}
export default [
  { ignores: ['dist/', 'vendor/', 'node_modules/', '**/*.cjs'] },
  {
    files: ['src/**/*.js', 'shared/**/*.js'],
    languageOptions: {
      globals: { ...globals.browser, Kawarp: 'readonly', LIBRARY_KEY: 'readonly', verseStyle: 'readonly' },
    },
    rules,
  },
  { files: ['*.mjs', 'test/**/*.mjs'], languageOptions: { globals: globals.node }, rules },
  {
    files: ['examples/mods/*.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, verse: 'readonly' } },
    rules,
  },
]
