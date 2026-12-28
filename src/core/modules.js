// Switching modules on and off while Deezer runs.
import { emit } from './app.js'
import { createModules } from './module-flags.js'

const modules = createModules(localStorage)
/** Whether each module is on, by id. */
export const enabled = modules.state
/** Give a module its start function, which may return a cleanup. It runs
 *  whenever the module is switched on, and now if it is on already. */
export const mountModule = modules.mount
export const addModule = modules.add

/** Bring everything in line with the switches, after one changed (`id`) or
 *  at the start (no id). */
export function applyModules(id) {
  emit('module', id)
  emit('config')
  emit('switched')
}
export function setModule(id, on) {
  modules.set(id, on)
  applyModules(id)
}
