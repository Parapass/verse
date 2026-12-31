// Verse for Deezer Desktop. This file loads the features; each is one file,
// and what they share is in core/ (state, settings, modules, page elements)
// and ../shared/ (the same code as in Verse for Android).
//
// build.mjs bundles all of it into dist/verse.js, which renderer.cjs injects
// into www.deezer.com. Features react to events (core/app.js) in the order
// they are loaded here.
import './customization.js'
import './lyrics.js'
import './lyrics-settings.js'
import './background.js'
import './sidebar.js'
import './playing-from.js'
import './details.js'
import './uploads.js'
import './menus.js'
import './share-links.js'
import './copyright.js'
import './releases.js'
import './album-dates.js'
import './new-releases.js'
import './compact.js'
import './song-rows.js'
import './top-tracks.js'
import './covers.js'
import './profile.js'
import './share-profile.js'
import './listening.js'
import './exclusive.js'
import './broadcast.js'
import './mods.js'
import { applyModules } from './core/modules.js'
import { syncPlayer } from './player.js'

applyModules()
setInterval(syncPlayer, 600)
