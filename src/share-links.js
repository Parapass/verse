// Direct share links (module `links`).
import { handleFetch } from './core/fetch.js'
import { mountModule } from './core/modules.js'

// Deezer's Share dialogs ask the gateway (share.getDynamicLink) for a
// link.deezer.com short link to the item. Answer that request here with
// the item's real deezer.com link instead, so the dialog shows and copies
// it. Only the request's own type and numeric id are used; anything
// unexpected goes to Deezer as usual.
const SHARE_TYPES = new Set(['track', 'album', 'playlist', 'artist', 'show', 'episode', 'profile'])

function directShareLink(body) {
  try {
    const { id, type } = JSON.parse(body)
    if (SHARE_TYPES.has(type) && /^\d{1,20}$/.test(String(id))) return `https://www.deezer.com/${type}/${id}`
  } catch {}
  return null
}

mountModule('links', () =>
  handleFetch((url, init) => {
    if (!url.includes('method=share.getDynamicLink') || typeof init?.body !== 'string') return

    const link = directShareLink(init.body)
    if (!link) return

    const body = JSON.stringify({ error: [], results: { url: link } })
    return Promise.resolve(new Response(body, { headers: { 'Content-Type': 'application/json' } }))
  }),
)
