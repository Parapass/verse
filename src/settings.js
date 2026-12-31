// The settings window. Features fill its pages: see `PAGES`.
import { addButton, h } from '../shared/util.js'
import { emit, on } from './core/app.js'
import { config, resetConfig, saveConfig } from './core/config.js'
import { MODULE_SPECS, TWEAKS } from './core/module-flags.js'
import { enabled, setModule } from './core/modules.js'
import { $, closeOnBackdrop, root } from './core/shell.js'
import { RANGE_NAMES } from './play-stats.js'

export const settingsDialog = $('#prefs')
closeOnBackdrop(settingsDialog)

/** The pages, in order. In `items` a string starts a group, an object is a
 *  setting (shared/settings.js) and a function adds content of its own.
 *  `when` hides a page whose module is off. */
export const PAGES = {
  Lyrics: { when: () => enabled.lyrics, items: [] },
  Appearance: { items: [] },
  Tweaks: { when: () => enabled.tweaks, items: [renderTweaks] },
  Modules: { items: [renderModuleSettings, 'Reset', renderResetSettings] },
}
let settingsPage = 'Lyrics'

/** Hide settings that do nothing with the current choices. */
function updateDependentControls() {
  const textured = ['Artwork', 'Kawarp'].includes(config.bg) && enabled.lyrics
  const visible = {
    Background: enabled.lyrics,
    bg: enabled.lyrics,
    place: config.artwork,
    earlyAll: config.early > 0,
    deezerTranslations: config.translations,
    soft: textured && config.bg === 'Artwork',
    motion: textured,
    light: textured,
    dim: textured,
    width: enabled.sidebar,
    cover: enabled.sidebar,
  }
  // Cover settings do nothing without lyrics or the sidebar.
  if (!enabled.sidebar && !enabled.lyrics) {
    for (const key of ['Cover and sidebar', 'artwork', 'place']) visible[key] = false
  }
  for (const row of root.querySelectorAll('#fields [data-setting]')) {
    row.hidden = visible[row.dataset.setting] === false
  }
}

export const note = (text) => h('p', { class: 'hint', textContent: text })

/** A row like that of a module: a name and what it is about, if that needs saying,
 *  then its controls. */
export const settingRow = (label, about, ...controls) =>
  h(
    'div',
    { class: 'row' },
    h('span', {}, h('b', { textContent: label }), ...(about ? [h('small', {}, about)] : [])),
    ...controls,
  )

function renderModuleSettings(fields) {
  fields.append(note('Turn Verse features on or off. Changes apply immediately and are saved in this Deezer profile.'))
  addSwitches(fields, MODULE_SPECS)
}

function addSwitches(fields, specs) {
  for (const [id, [label, description]] of Object.entries(specs)) addModuleSwitch(fields, id, label, description)
}

/** More rows below a tweak's switch while it is on, by the tweak's name. */
export const TWEAK_ROWS = {
  listening: (fields) =>
    fields.append(settingControl({ key: 'listening', type: 'choice', label: 'Show', options: RANGE_NAMES })),
}

function renderTweaks(fields) {
  for (const [heading, group] of Object.entries(TWEAKS)) {
    // Only where app/exclusive.cjs works.
    const shown = group.filter(([ids]) => ids[0] !== 'exclusive' || window.verseExclusive)
    if (shown.length) fields.append(h('h3', { textContent: heading }))
    for (const [ids, label, description] of shown) {
      addModuleSwitch(fields, ids, label, description)
      if (enabled[ids[0]]) TWEAK_ROWS[ids[0]]?.(fields)
    }
  }
}

/** The switch of a module, or of several, with its name and what it does. */
export function addModuleSwitch(fields, id, label, description) {
  const ids = [id].flat()
  const isOn = () => ids.some((each) => enabled[each])
  const input = h('input', { type: 'checkbox', checked: isOn(), dataset: { module: ids.join(' ') } })
  input.onchange = () => {
    try {
      for (const each of ids) setModule(each, input.checked)
    } catch {
      input.checked = isOn()
    }
    renderSettings()
  }
  fields.append(
    h(
      'label',
      { class: 'module' },
      h('span', {}, h('b', { textContent: label }), h('small', { textContent: description })),
      input,
    ),
  )
}

function renderResetSettings(fields) {
  fields.append(note('Restore display and playback preferences. Modules, imported lyrics and song offsets stay.'))
  addButton(fields, 'Restore default settings', () => {
    resetConfig()
    emit('config')
    renderSettings()
  })
}

/** How far a slider's track is filled, for verse.css. */
function fillSlider(input) {
  const { min, max, value } = input
  input.style.setProperty('--at', ((value - min) / (max - min)) * 100 + '%')
}

export function settingControl(item) {
  const { key, type } = item
  const row = h('label', { textContent: item.label, dataset: { setting: key } })
  let input
  if (type === 'choice') {
    input = h('select')
    for (const option of item.options) input.add(new Option(option, option))
    input.value = config[key]
  } else if (type === 'toggle') {
    input = h('input', { type: 'checkbox', checked: config[key] })
  } else {
    input = h('input', { type: 'range', min: item.min, max: item.max, step: item.step, value: config[key] })
    row.append(h('output', { textContent: config[key] + item.unit }))
    fillSlider(input)
  }
  input.oninput = () => {
    config[key] = type === 'toggle' ? input.checked : type === 'range' ? +input.value : input.value
    if (type === 'range') {
      row.querySelector('output').textContent = input.value + item.unit
      fillSlider(input)
    }
    saveConfig()
    emit('config', key)
    updateDependentControls()
  }
  row.append(input)
  return row
}

export function renderSettings() {
  const fields = $('#fields')
  const nav = $('nav div')
  const pages = Object.keys(PAGES).filter((page) => PAGES[page].when?.() ?? true)
  if (!pages.includes(settingsPage)) settingsPage = pages[0]
  const focused = root.activeElement?.closest?.('nav') ? settingsPage : null
  fields.replaceChildren()
  nav.replaceChildren()
  for (const page of pages) {
    const tab = addButton(nav, page, () => {
      settingsPage = page
      renderSettings()
      $('#fields').scrollTop = 0
    })
    if (page === settingsPage) {
      tab.className = 'chosen'
      tab.setAttribute('aria-current', 'page')
      if (focused) tab.focus({ preventScroll: true })
    }
  }
  for (const item of PAGES[settingsPage].items) {
    if (typeof item === 'string') fields.append(h('h3', { textContent: item, dataset: { setting: item } }))
    else if (typeof item === 'function') item(fields)
    else fields.append(settingControl(item))
  }
  updateDependentControls()
}

export function openSettings(page) {
  if (page) settingsPage = page
  renderSettings()
  $('#fields').scrollTop = 0
  if (!settingsDialog.open) settingsDialog.showModal()
}

$('#settings').onclick = () => openSettings()
on('track', () => settingsDialog.open && renderSettings())
