/** Events between features, by name. Listeners run in the order they came. */
export function createEvents() {
  const listeners = new Map()
  return {
    /** Run `listener` on every `event`. Returns a function that stops it. */
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event).add(listener)
      return () => listeners.get(event).delete(listener)
    },
    emit(event, ...details) {
      for (const listener of listeners.get(event) || []) listener(...details)
    },
  }
}
