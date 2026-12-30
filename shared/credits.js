// Who uploaded and made a sync on Spicy Lyrics: a name with a small avatar.
import { h } from './util.js'

/** Discord's pictures: a person's own, theirs on one server, or a default one. */
const AVATAR =
  /^https:\/\/cdn\.discordapp\.com\/(?:avatars\/\d{1,20}|guilds\/\d{1,20}\/users\/\d{1,20}\/avatars|embed\/avatars)\/\w{1,60}\.(?:webp|png|jpg|gif)$/
/** Characters that show nothing, some of which count as letters. */
const UNSEEN = /[\p{C}\p{M}\p{Z}\u115f\u1160\u2800\u3164\uffa0]/gu

/** The credited people as { role, name, url, avatar }. `name` is '' when there
 *  is nothing to see in it, and `avatar` when there is none. */
export function creditedPeople(credits) {
  const people = []
  for (const role of ['Uploader', 'Maker']) {
    const { username, url, avatar } = credits?.[role] || {}
    if (typeof url !== 'string' || !url.startsWith('https://spicylyrics.org/')) continue
    const picture = String(avatar || '').split('?')[0]
    people.push({
      role,
      name: String(username ?? '').replace(UNSEEN, '') ? String(username) : '',
      url,
      avatar: AVATAR.test(picture) ? picture + '?size=64' : '',
    })
  }
  return people
}

/** A person as elements and text. `load` turns the avatar's address into one
 *  that the page can load. */
export function drawPerson({ name, avatar }, load = (url) => url) {
  const label = name || 'No name'
  if (!avatar) return [label]
  const face = h('img', { class: 'face', alt: name ? '' : label, title: label, referrerPolicy: 'no-referrer' })
  face.onerror = () => face.replaceWith(name ? '' : label)
  face.src = load(avatar)
  return name ? [face, name] : [face]
}
