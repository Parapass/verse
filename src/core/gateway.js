// Deezer's private web API (same origin, uses the signed-in session). The
// session token is fetched once and refreshed after a failure.
async function gatewayCall(method, params, token = 'null') {
  const query = new URLSearchParams({ method, api_version: '1.0', api_token: token, input: '3' })
  const response = await fetch('/ajax/gw-light.php?' + query, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify(params),
    redirect: 'error',
    signal: AbortSignal.timeout(7000),
  })
  if (!response.ok) throw Error('Deezer gateway unavailable')
  const body = await response.json()
  if (body.error && Object.keys(body.error).length) throw Error(Object.values(body.error)[0])
  return body.results
}

let gatewayToken = null
/** Call a gateway method as the signed-in user. Throws when signed out. */
export async function gateway(method, params) {
  gatewayToken ??= gatewayCall('deezer.getUserData', {}).then((user) => {
    if (!(Number(user?.USER?.USER_ID) > 0) || !user.checkForm) throw Error('Not signed in')
    return user.checkForm
  })
  try {
    return await gatewayCall(method, params, await gatewayToken)
  } catch (error) {
    gatewayToken = null
    throw error
  }
}

/** A Deezer song object for any track id, from the gateway (works for
 *  unreleased tracks). Only the id when the lookup fails. */
export async function songById(id) {
  try {
    const song = await gateway('song.getData', { sng_id: id })
    if (String(song?.SNG_ID) === id) return song
  } catch {}
  return { SNG_ID: id }
}
