// How often the lyrics light up. A screen only shows something new at its own
// steps, so updates take every step, every second one and so on, whichever comes
// closest to the rate asked for. Anything in between would look uneven.
const SAMPLES = 8
/** Longer gaps are from a covered window or a busy computer. */
const SLOWEST = 50
/** How often to measure the screen again: the window may move to another. */
const MEASURE_EVERY = 30000

export function createPacer() {
  let screen = 0
  let measuredAt = -Infinity
  let left = SAMPLES
  let best = Infinity
  let last
  return {
    /** Frames were left out, so the next gap says nothing about the screen. */
    skip: () => (last = undefined),
    /** Milliseconds from the frame at `now` until the next should be asked for,
     *  for `rate` updates a second. 0 is right away. */
    wait(now, rate) {
      if (now - measuredAt >= MEASURE_EVERY) {
        if (now > last && now - last <= SLOWEST) {
          best = Math.min(best, now - last)
          left--
        }
        last = now
        if (left) return 0
        screen = best
        measuredAt = now
        left = SAMPLES
        best = Infinity
        last = undefined
      }
      const steps = Math.max(1, Math.round(1000 / rate / screen))
      // Half a step early, to be sure of the frame that is meant.
      return steps === 1 ? 0 : (steps - 0.5) * screen
    },
  }
}
