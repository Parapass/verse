// While Spicy Lyrics' box waits for a click, whatever depends on it waits too.
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function createGate() {
  let shown = false
  /** When the box was last taken away. */
  let passedAt = 0
  let waiting = []
  const passed = () => (shown ? new Promise((resolve) => waiting.push(resolve)) : Promise.resolve())
  return {
    /** The box is there, or not. */
    set(next) {
      if (shown && !next) passedAt = Date.now()
      shown = next
      if (shown) return
      for (const resolve of waiting.splice(0)) resolve()
    },
    shown: () => shown,
    /** Resolves when no box is there. */
    passed,
    /** The answer, unless it takes longer than `ms`. The time with the box, which
     *  is the user's, does not count. */
    async within(answer, ms) {
      let since = Date.now()
      let settled = false
      const done = () => (settled = true)
      answer.then(done, done)
      for (;;) {
        const left = since + ms - Date.now()
        if (left <= 0) throw Error('Timeout')
        await Promise.race([answer, sleep(left)])
        if (settled) return answer
        await Promise.race([answer, passed()])
        if (settled) return answer
        since = Math.max(since, passedAt)
      }
    },
  }
}
