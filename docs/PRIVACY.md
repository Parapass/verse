# Privacy

What Verse sends to others, mostly to show lyrics. Verse has no server of its own and collects nothing.

## Spicy Lyrics

With a client key (`sl_pk_...`), Verse uses the **Spicy Lyrics SDK**. When you first ask for lyrics, the SDK opens a small frame from Spicy Lyrics on Deezer's page. That frame receives your IP address and technical details of your browser and connection, and passes them to Cloudflare Turnstile to check that a person is using the lyrics. Sometimes it asks for a click. What happens to that data is in Spicy Lyrics' [SDK Privacy Notice](https://developers.spicylyrics.org/privacy/sdk).

Verse itself gives the SDK only the song: its title, artist and length, and its ISRC or Spotify ID. Nothing about you or your Deezer account is sent.

With your own server key (Linux, see [DEVELOPMENT.md](DEVELOPMENT.md)) there is no frame and no check. The same details of the song go straight to Spicy Lyrics' API, which sees your IP address.

Spicy Lyrics also names who uploaded and made a sync. Their small pictures come from Discord, which sees your IP address and which picture it was, but not the song.

Saved lyrics from Spicy Lyrics are deleted from your device 30 days after they were last received, as its terms ask.

## Deezer and lrc.red

Deezer's own lyrics are asked for as a signed-out visitor, with the song's ID and your language. Translations and Apple Music's lyrics from lrc.red are asked for with the song's ISRC. Both see your IP address, like any website.

## Last.fm, scrobble.now and Discord

Nothing goes to these until you turn on Scrobbling or Discord status under Sharing in Verse's settings.

Last.fm and scrobble.now, if you connect them, get the title, artist, album and length of what you play, and when. The sign-in and plays that are still to be sent are in `scrobbling.json` in Verse's settings folder on your computer. Disconnecting deletes them. What a service already has stays there.

The Discord app on your computer gets the playing song's title, artists, album, cover, link and time, and shows them to whoever can see your status.

## GitHub

While Deezer is open, Verse asks GitHub every six hours whether there is a new version, and downloads it when you press Update. It gets the names of distributors from there too. GitHub sees your IP address, and nothing about you or your music is sent.

Verse isn't directed at children.
