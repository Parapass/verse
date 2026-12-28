// Deezer sends a name of its own as User-Agent with every request, also from
// the frames in its page, where scripts see the browser's real one. Cloudflare,
// which checks for Spicy Lyrics that a person is listening, does not trust that.
// So the requests of that check say which browser this is.
const URLS = ['https://fhost.sdkcompanion.spicylyrics.org/*', 'https://challenges.cloudflare.com/*']

module.exports = function identify(session, userAgent) {
  session.webRequest.onBeforeSendHeaders({ urls: URLS }, ({ requestHeaders }, callback) => {
    callback({ requestHeaders: { ...requestHeaders, 'User-Agent': userAgent } })
  })
}
