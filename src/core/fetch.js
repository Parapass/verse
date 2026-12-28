// Answering some of the page's own requests. Modules share one replacement of
// window.fetch, so they can be switched off in any order.

const handlers = new Set()
let original = null

function patched(input, init) {
  // Goes to the server, past the handlers.
  const send = (nextInput = input, nextInit = init) => original.call(window, nextInput, nextInit)

  for (const handler of handlers) {
    try {
      const response = handler(String(input?.url ?? input), init, send)
      if (response) return response
    } catch {}
  }
  return send()
}

/** `handler(url, init, send)` returns a promise of a Response, or nothing to
 *  leave the request alone. Returns how to stop. */
export function handleFetch(handler) {
  if (!original) {
    original = window.fetch
    window.fetch = patched
  }
  handlers.add(handler)

  return () => {
    handlers.delete(handler)
    if (!handlers.size && window.fetch === patched) {
      window.fetch = original
      original = null
    }
  }
}
