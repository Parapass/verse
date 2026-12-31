// The lyrics on screen: draws the rows, lights up what is being sung and
// scrolls along. The app decides when to draw a frame and what time it is.
import { addButton, h } from './util.js'
import { prepare } from './rows.js'
import { interludeState, liveLines, wordStates } from './timing.js'

/** - `box` is the scrolling element, `resumeButton` shows while following is paused
 *  - `config` holds the settings (settings.js), read on every use
 *  - `seek(row)` runs when a line is chosen, `duration()` gives the song's length
 *  - `empty(data)` gives the elements to show below a message
 *  - `credits(data)` gives the elements to show after the songwriters
 *  - `changed()` runs when the next frame has something new to show
 *  - `pauseOn` lists the events that count as the user scrolling */
export function createLyricsView({
  box,
  resumeButton,
  config,
  seek,
  duration,
  empty = () => [],
  credits = () => [],
  changed = () => {},
  pauseOn = ['wheel', 'touchstart', 'pointerdown'],
}) {
  /** Lyric lines of the current song, ready to draw. */
  let rows = []
  /** While the user scrolls, following pauses until this Date.now(). */
  let manualUntil = 0
  /** Joined indices of the live lines, null to work them out again. */
  let liveKey = null
  /** The live lines stay the same from `since` until `until`. */
  let span = { live: [], since: 0, until: 0 }
  /** Lines carrying the live and near classes. */
  let marked = { live: [], near: [] }
  let lastTime = -Infinity
  /** When the place of the live lines was last looked at. Gliding there takes less. */
  let checked = 0
  const CHECK = 900

  // ----------------------------------------------------------------- drawing

  function appendWords(parent, words) {
    for (const word of words) {
      word.fill = word.bloom = word.stage = undefined
      word.el = h('span', { class: 'w', textContent: word.text, dataset: { ink: word.text } })
      parent.append(word.el)
    }
  }

  function drawInterlude(row) {
    row.dots = [0, 1, 2].map(() => h('i'))
    row.lit = []
    row.el = addButton(box, '', () => seek(row))
    row.el.className = row.opposite ? 'gap opposite' : 'gap'
    row.el.setAttribute('aria-label', 'Instrumental')
    row.el.append(h('span', {}, h('span', {}, ...row.dots)))
  }

  function drawLine(row) {
    if (row.gap) return drawInterlude(row)
    const line = addButton(box, row.text || '', () => seek(row))
    row.el = line
    line.classList.toggle('opposite', !!row.opposite)
    if (row.words.length) {
      line.textContent = row.prefix || ''
      appendWords(line, row.words)
    }
    // Each background part has its own row under the line.
    for (const part of [row.bg, ...(row.stack || [])]) {
      if (!part?.text) continue
      part.words ||= []
      const backing = h('span', { class: 'bg', textContent: part.words.length ? part.prefix || '' : part.text })
      appendWords(backing, part.words)
      line.append(backing)
    }
    if (row.translation) line.append(h('small', { textContent: row.translation }))
  }

  /** Draw lyrics or a message. `keep` holds the reader's place, for the same
   *  lyrics drawn again. */
  function draw(data = {}, keep = false) {
    let place = null
    if (keep && manualUntil && rows.length) {
      const top = box.scrollTop
      const i = Math.max(
        0,
        rows.findIndex((row) => row.el.offsetTop + row.el.offsetHeight > top),
      )
      place = { i, by: top - rows[i].el.offsetTop }
    }
    rows = data.rows?.length ? prepare(data, config) : []
    marked = { live: [], near: [] }
    if (!place) {
      manualUntil = 0
      resumeButton.hidden = true
      box.classList.remove('browsing')
    }
    refollow()
    box.replaceChildren()
    box.scrollTop = 0
    const unsynced = !rows.length && !!data.lines?.length
    box.classList.toggle('unsynced', unsynced)
    box.classList.toggle('notice', !rows.length && !unsynced)
    if (unsynced) {
      // Nothing to follow or to seek to: text that the reader scrolls.
      box.append(...data.lines.map((textContent) => h('p', { class: 'text', textContent })))
      return drawCredits(data)
    }
    if (!rows.length) {
      // Shown as a headline, so without a final full stop.
      if (data.message) box.append(h('p', { textContent: data.message.replace(/(?<!\.)\.$/, '') }))
      box.append(...empty(data))
      return
    }
    rows.forEach(drawLine)
    drawCredits(data)
    if (place && rows[place.i]) box.scrollTop = rows[place.i].el.offsetTop + place.by
  }

  /** Songwriters at the end of the lyrics, like Apple Music. */
  function drawCredits(data) {
    const writers = (data.writers || []).filter(Boolean)
    if (writers.length) {
      const names = writers.length > 1 ? writers.slice(0, -1).join(', ') + ' & ' + writers.at(-1) : writers[0]
      box.append(h('p', { class: 'writers', textContent: 'Written by: ' + names }))
    }
    box.append(...credits(data))
    if (data.lrcRed) {
      const link = { href: 'https://lrc.red/', target: '_blank', rel: 'noopener noreferrer', textContent: 'lrc.red' }
      box.append(h('p', { class: 'writers' }, data.lrcRed + ' from ', h('a', link)))
    }
  }

  // --------------------------------------------------------------- following

  /** Work out the live lines again, and scroll there without gliding. */
  function refollow() {
    liveKey = null
    lastTime = -Infinity
    changed()
  }
  /** Work out the live lines again, as after a setting changed. */
  function relight() {
    liveKey = null
    changed()
  }
  /** Stop waiting for the user, and glide back to the live lines. */
  function resume() {
    manualUntil = 0
    liveKey = null
    changed()
  }
  resumeButton.onclick = resume

  function browse() {
    if (!rows.length) return
    manualUntil = Date.now() + config.delay * 1000
    changed()
  }
  for (const type of pauseOn) box.addEventListener(type, browse, { passive: true })
  // A flick keeps scrolling after the finger has left.
  box.addEventListener('scroll', () => manualUntil && browse(), { passive: true })

  function markLines(live, t) {
    // Interludes above the live block shrink away (a CSS transition), so
    // aim the scroll at where the block will be once they have.
    let collapsing = 0
    for (const i of marked.live) if (rows[i].gap && i < live[0]) collapsing += rows[i].el.offsetHeight
    const beside = live.flatMap((i) => [i - 1, i + 1]).filter((i) => rows[i] && !live.includes(i))
    const next = { live, near: [...new Set(beside)] }
    for (const name of ['live', 'near']) {
      for (const i of marked[name]) if (!next[name].includes(i)) rows[i].el.classList.remove(name)
      for (const i of next[name]) if (!marked[name].includes(i)) rows[i].el.classList.add(name)
    }
    marked = next
    if (!manualUntil) scrollToLive(live, t, collapsing)
  }

  /** Where to scroll for the live lines. */
  function placeOf(live, t) {
    const row = rows[live[0] ?? 0]
    const first = row.el
    const last = rows[live.at(-1) ?? 0].el
    const room = box.clientHeight
    // Centre the whole live block when it fits, otherwise its first line.
    const block = last.offsetTop + last.offsetHeight - first.offsetTop
    const height = block < room * 0.7 ? block : first.offsetHeight
    const centred = first.offsetTop - (room - height) * 0.43
    // Above and below this much of the box, lines fade out.
    const [from, to] = [room * 0.14, room * 0.8]
    if (row.gap || height < room * 0.86) return centred
    // Too tall to see at once: start at its top, and keep what is sung in sight.
    const start = first.offsetTop - from
    const most = Math.max(0, height - (to - from))
    return start + Math.min(most, Math.max(0, sungPart(row, live[0], t) + from - room * 0.43))
  }

  /** How far down a line it is sung, in pixels. */
  function sungPart(row, i, t) {
    const word = row.words.filter(({ at }) => at <= t).at(-1) || row.words[0]
    if (word) {
      const at = word.el.getBoundingClientRect()
      return at.top + at.height / 2 - row.el.getBoundingClientRect().top
    }
    // Without times for words, as far as the line has come.
    const until = Number.isFinite(row.until) ? row.until : (rows[i + 1]?.start ?? row.start + 5)
    const part = (t - row.start) / Math.max(0.1, until - row.start)
    const below = row.el.querySelector('small')?.offsetHeight || 0
    return Math.min(1, Math.max(0, part)) * (row.el.offsetHeight - below)
  }

  function scrollToLive(live, t, collapsing) {
    checked = Date.now()
    box.scrollTo({
      top: placeOf(live, t) - collapsing,
      behavior: config.smooth && Math.abs(lastTime - t) < 2 ? 'smooth' : 'instant',
    })
  }

  /** Now and then, see that the live lines are still in place: a tall line moves on,
   *  and text wraps differently after a font has loaded or the box has another size. */
  function keepInPlace(t) {
    if (manualUntil || Date.now() - checked < CHECK) return
    checked = Date.now()
    const end = box.scrollHeight - box.clientHeight
    const top = Math.min(end, Math.max(0, placeOf(marked.live, t)))
    if (Math.abs(top - box.scrollTop) > 10) scrollToLive(marked.live, t, 0)
  }

  // ------------------------------------------------------------- every frame

  function paintInterlude(row, t) {
    const { lit, out } = interludeState(row, t)
    row.dots.forEach((dot, i) => {
      if (row.lit[i] !== lit[i]) dot.style.setProperty('--lit', (row.lit[i] = lit[i]))
    })
    if (row.out !== out) row.el.style.setProperty('--out', (row.out = out))
  }

  /** A word has the class `now` while it is being sung and `sung` after it. Only
   *  `now` needs --fill: with many background vocals a hundred words can be live,
   *  and drawing each of them partly filled is most of the work. */
  function paintWord(word, fill, bloom) {
    if (word.fill !== fill) {
      const stage = fill <= 0 ? '' : fill < 100 ? 'now' : 'sung'
      if (word.stage !== stage) {
        word.stage = stage
        word.el.classList.toggle('now', stage === 'now')
        word.el.classList.toggle('sung', stage === 'sung')
      }
      word.fill = fill
      word.el.style.setProperty('--fill', fill + '%')
    }
    if (word.bloom !== bloom) {
      word.bloom = bloom
      word.el.classList.toggle('held', bloom > 0)
      word.el.style.setProperty('--bloom', String(bloom * 0.58))
    }
  }

  function paintLine(row, t, next) {
    const options = { early: config.early, all: config.earlyAll, glow: config.glow, duration: duration() }
    for (const part of [row, row.bg, ...(row.stack || [])]) {
      if (part) wordStates(part.words, t, row, next, options, paintWord)
    }
  }

  /** Show the lyrics as they are `t` seconds into the song. */
  function paint(t) {
    if (!rows.length) return
    if (manualUntil && Date.now() >= manualUntil) {
      manualUntil = 0
      liveKey = null
    }
    if (resumeButton.hidden === !!manualUntil) {
      resumeButton.hidden = !manualUntil
      box.classList.toggle('browsing', !!manualUntil)
    }
    if (liveKey === null || t < span.since || t >= span.until) {
      span = { ...liveLines(rows, t, config.early, config.earlyAll), since: t }
      const key = span.live.join()
      if (key !== liveKey) {
        liveKey = key
        markLines(span.live, t)
      }
    }
    keepInPlace(t)
    lastTime = t
    for (const i of span.live) {
      const row = rows[i]
      if (row.gap) paintInterlude(row, t)
      else paintLine(row, t, rows[i + 1]?.at)
    }
  }

  return {
    draw,
    paint,
    refollow,
    relight,
    resume,
    /** Forget the lyrics without drawing anything in their place. */
    clear() {
      rows = []
      marked = { live: [], near: [] }
    },
    get count() {
      return rows.length
    },
    /** When following resumes (a Date.now()), or 0 while it does. */
    get pausedUntil() {
      return manualUntil
    },
  }
}
