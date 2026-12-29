// What Deezer's account data (deezer.getUserData) says about the user, for
// their profile, and where it takes a new picture. Nothing here touches the page.

const country = (code) => {
  if (!/^[A-Z]{2}$/.test(code || '')) return ''
  return new Intl.DisplayNames('en', { type: 'region' }).of(code)
}
/** A date such as 2019-04-07, which has no time zone. */
const day = (date) => {
  const time = Date.parse(String(date || '').slice(0, 10) + 'T00:00:00Z')
  if (!(time > 0)) return ''
  return new Date(time).toLocaleDateString('en', { dateStyle: 'medium', timeZone: 'UTC' })
}
const QUALITIES = [
  ['lossless', 'Lossless'],
  ['high', '320 kbps'],
  ['standard', '128 kbps'],
]

/** [label, value] pairs. Leaves out what Deezer doesn't tell. */
export function accountFacts(data) {
  const { USER = {}, OFFER_NAME: plan } = data || {}
  const options = USER.OPTIONS || {}
  const quality = QUALITIES.find(([name]) => options.web_sound_quality?.[name])
  const devices = Number(USER.DEVICES_COUNT)
  return [
    ['Plan', plan === 'free' ? 'Deezer Free' : plan],
    ['Subscription country', country(options.license_country)],
    ['Recommendations from', country(USER.RECOMMENDATION_COUNTRY)],
    ['Best quality', quality?.[1]],
    ['Devices', devices > 0 ? String(devices) : ''],
    ['Member since', day(USER.INSCRIPTION_DATE)],
  ].filter(([, value]) => typeof value === 'string' && value)
}

/** The same address that Deezer's Account page sends a new picture to. */
export function pictureUpload({ USER, SESSION_ID, SETTING_REFERER_UPLOAD }) {
  const query = new URLSearchParams({
    sid: SESSION_ID,
    id: USER.USER_ID,
    resize: 1,
    directory: 'user',
    type: 'picture',
    referer: SETTING_REFERER_UPLOAD || '',
    file: 'picture.jpg',
  })
  return 'https://upload.deezer.com/?' + query
}

/** `address` of a user's picture with `next` in place of the picture `old`. */
export function withPicture(address, old, next) {
  return address.replaceAll(`/images/user/${old}/`, `/images/user/${next}/`)
}
