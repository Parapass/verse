import { h } from '../shared/util.js'
import { currentSong, on, player, track, view } from './core/app.js'
import { gateway } from './core/gateway.js'
import { $ } from './core/shell.js'

// The sidebar header names where the track is playing from, like Spotify:
// the playlist, album or artist it was started from, linked to its page.
// Deezer's player reports the context as { TYPE, ID }. TYPE is one of ~200
// log contexts; this table, taken from Deezer's own log_contexts map, lists
// the ones the header can name. Anything else (a single track, search,
// radios, mixes) falls back to the track's album.
const CONTEXT_KINDS = {
  album:
    'album_api album_discography album_page artist_discography artist_highlight ' +
    'artist_highlight_album collection_album dynamic_page_album explore_picks_album ' +
    'explore_region_album explore_releases_album history_album home_album landingalbum ' +
    'menu_panel_album menu_panel_notification_album notification_album profile_albums ' +
    'profile_suggest_albums profile_top_albums recently_played_album search_album ' +
    'search_no_result_album search_top_album suggest_album ticker_album tops_album tops_news ' +
    'track_related_album',
  playlist:
    'album_similar_playlist artist_highlight_playlist artist_similar_playlist collection_playlist ' +
    'dynamic_page_playlist history_playlist home_playlist landingplaylist ' +
    'menu_panel_notification_playlist menu_panel_playlist moods_page notification_playlist ' +
    'player_default_playlist playlist_api playlist_page playlist_radio ' +
    'profile_limited_offline_playlists profile_playlists profile_suggest_playlists ' +
    'profile_top_playlists recently_played_playlist search_playlist search_top_playlist ' +
    'suggest_playlist ticker_playlist tops_playlist',
  artist:
    'album_similar_artist artist_api artist_radio artist_similar_artist artist_smartradio ' +
    'discovery_smartradio dynamic_page_artist_radio feature_smartradio history_artist ' +
    'home_artist_radio landingartist menu_panel_notification_artist notification_artistradio ' +
    'profile_artists profile_suggest_artists profile_top_artists recently_played_artist search_artist ' +
    'search_artist_mix search_no_result_artist smartradio_page suggest_artist tops_artist ' +
    'up_next_artist',
  flow:
    'car_user_radio dynamic_page_flow_config dynamic_page_user_radio flow_offline flow_tab_flow ' +
    'home_user_radio multi_flow_user_radio profile_user_radio recently_played_user_radio ' +
    'search_flow_config search_top_flow_config search_top_user_radio search_user_radio ' +
    'sidebar_flow_config sidebar_user_radio',
}
const contextKind = new Map(
  Object.entries(CONTEXT_KINDS).flatMap(([kind, types]) => types.split(' ').map((type) => [type, kind])),
)
const LOVED_CONTEXTS = new Set(['profile_loved', 'user_profile_loved', 'collection_track'])

const fromTitle = $('section header b')
const contextNames = new Map()
let shownContext = ''

/** Where the current track is playing from: { key, name?, kind?, id?, route? } */
function playingFrom() {
  const context = player()?.getContext?.() || {}
  const type = String(context.TYPE || '')
  const id = String(context.ID || '')
  const kind = contextKind.get(type)
  if (LOVED_CONTEXTS.has(type)) return { key: 'loved', name: 'Favorite tracks', route: 'library/loved' }
  if (kind === 'flow') return { key: 'flow', name: 'Flow' }
  if (/^\d+$/.test(id) && (kind === 'album' || kind === 'playlist' || kind === 'artist')) {
    return { key: kind + ':' + id, kind, id, route: kind + '/' + id }
  }
  const album = String(currentSong().ALB_ID || '')
  if (!album) return { key: 'none', name: track.album || 'Now Playing' }
  return { key: 'album:' + album, kind: 'album', id: album, route: 'album/' + album }
}

/** Name for an album, playlist or artist: from the current song when it
 *  matches, otherwise from Deezer's gateway (works for private playlists). */
async function contextName({ kind, id }) {
  const song = currentSong()
  if (kind === 'album' && String(song.ALB_ID) === id && song.ALB_TITLE) return song.ALB_TITLE
  if (kind === 'artist' && String(song.ART_ID) === id && song.ART_NAME) return song.ART_NAME
  if (kind === 'album') return (await gateway('album.getData', { alb_id: id }))?.ALB_TITLE
  if (kind === 'artist') return (await gateway('artist.getData', { art_id: id }))?.ART_NAME
  const page = await gateway('deezer.pagePlaylist', {
    playlist_id: id,
    lang: 'us',
    nb: 0,
    start: 0,
    tab: 0,
    tags: false,
    header: true,
  })
  return page?.DATA?.TITLE
}

/** Open a Deezer page in-app. The desktop app routes on the URL hash, so
 *  changing it navigates without reloading (and without losing Verse). */
function openDeezerPage(route) {
  const locale = location.hash.match(/^#\/([a-z]{2}(?:-[a-z]{2})?)\//i)?.[1] || 'us'
  location.hash = `#/${locale}/${route}`
}

function showPlayingFrom(source, name) {
  fromTitle.replaceChildren()
  if (!name) return
  if (!source.route) {
    fromTitle.textContent = name
    return
  }
  const label = 'Open ' + (source.kind || 'playlist')
  fromTitle.append(
    h('button', { id: 'from', textContent: name, title: label, onclick: () => openDeezerPage(source.route) }),
  )
}

export function updatePlayingFrom() {
  const source = playingFrom()
  if (source.key === shownContext) return
  shownContext = source.key
  if (source.name || contextNames.has(source.key)) {
    showPlayingFrom(source, source.name || contextNames.get(source.key))
    return
  }
  showPlayingFrom(source, '')
  contextName(source)
    .catch(() => null)
    .then((name) => {
      if (name) {
        if (contextNames.size >= 100) contextNames.delete(contextNames.keys().next().value)
        contextNames.set(source.key, name)
      }
      if (shownContext !== source.key) return
      if (name) return showPlayingFrom(source, name)
      // Name unavailable: show the track's album, linked to the album.
      const album = String(currentSong().ALB_ID || '')
      showPlayingFrom({ kind: 'album', route: album && 'album/' + album }, track.album || 'Now Playing')
    })
}

on('view', () => view && updatePlayingFrom())
