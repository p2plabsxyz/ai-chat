// Web search in AI Chat: its steps in plain words, the sources under an
// answer, the [n] in an answer as links to them, and the text an answer is
// saved as, sources included. The document is passed in, so tests run this
// as it is (test/llm/ai-chat-web.test.js).

import { statusWords } from './status.js'
import { linkLabel, whyText } from './read.js'

// Whether web search is on, per computer: on unless turned off.
export const WEB_KEY = 'peersky:ai-chat:web'
// Room a search's sources take in the model's context: the AI mesh reads at
// most 12,000 characters of pages (lib/web DEFAULTS.maxChars), with its
// instructions and each source's title and address.
export const WEB_RESERVE = { tokens: 3800, bytes: 16 * 1024 }
// Less for a question with files, which the model may not search at all and
// which needs a link more than pages: its pictures keep their size, and a
// page's small print stays readable.
export const FILES_WEB_RESERVE = { tokens: 1500, bytes: 8 * 1024 }
// The least a search's pages take beside a long chat: PeerSky gives them
// what the chat leaves, never under 1,500 characters (src/llm/search.js
// MIN_SOURCE_CHARS).
export const MIN_PAGES_TOKENS = 500
const MAX_SOURCES = 12

export function webOn (storage = globalThis.localStorage) {
  try {
    return storage?.getItem(WEB_KEY) !== '0'
  } catch {
    return true
  }
}

export function saveWeb (on, storage = globalThis.localStorage) {
  try { storage?.setItem(WEB_KEY, on ? '1' : '0') } catch {}
}

// Text from a page, as a label: no control characters, one line, bounded.
function plain (value, max) {
  let out = ''
  for (const ch of String(value ?? '')) {
    const c = ch.codePointAt(0)
    out += c < 32 || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029 ? ' ' : ch
    if (out.length > max * 2) break
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, max)
}

export function hostOf (url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '')
  } catch {
    return ''
  }
}

/**
 * Sources as the page shows and links them: numbered 1 to 99, each an
 * http or https address, at most 12, in number order.
 * @returns {Array<{ n: number, title: string, url: string, host: string }>}
 */
export function cleanSources (list) {
  const out = []
  const seen = new Set()
  for (const s of Array.isArray(list) ? list : []) {
    const n = Number(s?.n)
    if (!Number.isInteger(n) || n < 1 || n > 99 || seen.has(n)) continue
    let url
    try {
      url = new URL(String(s?.url ?? ''))
    } catch {
      continue
    }
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) continue
    const host = url.hostname.replace(/^www\./i, '')
    if (!host) continue
    seen.add(n)
    out.push({ n, title: plain(s.title, 200) || host, url: url.href, host })
    if (out.length === MAX_SOURCES) break
  }
  return out.sort((a, b) => a.n - b.n)
}

/**
 * How far a search got, from its steps: { phase, queries, searched, pages,
 * site, done }. site is the first page read's. done is { searched, reason,
 * sources } once the search is over.
 */
export function searchStep (state, step) {
  const s = { phase: '', queries: [], searched: 0, pages: 0, site: '', done: null, ...(state || {}) }
  switch (step?.step) {
    case 'queries':
      return { ...s, phase: 'queries' }
    case 'searching':
      return { ...s, phase: 'searching', queries: (Array.isArray(step.queries) ? step.queries : []).map((q) => plain(q, 120)).filter(Boolean), searched: 0 }
    case 'searched':
      return { ...s, phase: 'searching', searched: s.searched + 1 }
    case 'reading': {
      const sources = cleanSources(step.sources)
      return { ...s, phase: 'reading', pages: sources.length, site: sources[0]?.host || '' }
    }
    case 'answering':
      return { ...s, phase: 'answering' }
    case 'done':
      return {
        ...s,
        phase: 'done',
        done: {
          searched: step.searched === true,
          reason: ['blocked', 'offline', 'no-results'].includes(step.reason) ? step.reason : null,
          sources: cleanSources(step.sources),
          // Not searched, though the answer may be out of date without the web.
          ...(step.searched !== true && step.stale === true ? { stale: true } : {})
        }
      }
    default:
      return s
  }
}

/**
 * The line in place of Thinking while a search runs, as PeerSky on the phone
 * says it: the search words being written, the words searched for, then the
 * site of the first page read and how many more. '' once it answers, when
 * the Thinking line itself shows.
 */
export function stepText (state) {
  if (state?.phase === 'queries') return 'Deciding what to search for'
  if (state?.phase === 'searching') {
    const q = statusWords(state.queries[Math.min(state.searched, state.queries.length - 1)])
    return q ? `Searching the web for “${q}”` : 'Searching the web'
  }
  if (state?.phase === 'reading') {
    if (!state.site) return 'Reading the pages'
    const more = state.pages - 1
    return more > 0 ? `Reading ${state.site} and ${more} more page${more === 1 ? '' : 's'}` : `Reading ${state.site}`
  }
  return ''
}

// What web search sends, and how to keep the IP address out of it.
export const VPN_LINE = 'Turn on a VPN so DuckDuckGo and the sites don\'t see your IP address.'

/** The globe's title: on or off, what that means, and the VPN line. */
export function webTitle (on) {
  return on
    ? `Search the web: on\n${VPN_LINE}`
    : `Search the web: off\nA question that needs the web, like news or weather, turns it on.\n${VPN_LINE}`
}

/**
 * A note above an answer: web search turned itself on for it ('auto'), or
 * the web could not help. '' for none.
 */
export function webNote (reason) {
  if (reason === 'auto') return 'Web search is on now, since this needs the web.'
  // Kept with answers from before questions with files could be searched.
  if (reason === 'files') return 'Web search stays off for questions with files, so nothing from them leaves this computer.'
  if (typeof reason === 'string' && reason.startsWith(FILES_NOTE)) {
    let words = []
    try {
      words = searchWords(JSON.parse(reason.slice(FILES_NOTE.length)))
    } catch {}
    const what = words.length ? `: ${words.map((q) => `“${q}”`).join(', ')}` : ''
    return `Searched the web for words from your files${what}. The files themselves stayed on this computer.`
  }
  if (typeof reason === 'string' && reason.startsWith(LINKS_NOTE)) {
    let list = []
    try {
      list = JSON.parse(reason.slice(LINKS_NOTE.length))
    } catch {}
    const lines = (Array.isArray(list) ? list : []).slice(0, 3)
      .filter((u) => typeof u?.u === 'string')
      .map((u) => `Could not read ${linkLabel(u.u)}: ${whyText(String(u.w || ''), Number.isInteger(u.s) ? u.s : 0)}.`)
    return lines.join(' ')
  }
  // With the globe off: who someone is, what something is, how it stands now.
  if (reason === 'stale') return 'This answer is from the model alone, so it may be out of date. Turn on the globe to search the web for questions like this.'
  if (reason === 'blocked' || reason === 'offline') return 'Could not search the web, so this answer is from the model alone.'
  if (reason === 'no-results') return 'The web search found nothing, so this answer is from the model alone.'
  return ''
}

// A question with files that was searched: its note names the words, kept
// in the reason, which is saved with the answer.
const FILES_NOTE = 'files:'
// The model wrote them: no direction or other format characters either, so
// they read as they are.
const searchWords = (list) => (Array.isArray(list) ? list : []).map((q) => plain(String(q ?? '').replace(/\p{Cf}/gu, ''), 120)).filter(Boolean).slice(0, 3)
export function filesNote (queries) {
  return FILES_NOTE + JSON.stringify(searchWords(queries))
}

// The links of a question that could not be read, kept in the reason, which
// is saved with the answer.
const LINKS_NOTE = 'links:'
export function linksNote (unread) {
  const list = (Array.isArray(unread) ? unread : []).slice(0, 3)
    .filter((u) => typeof u?.url === 'string')
    .map((u) => ({ u: u.url.slice(0, 2048), w: String(u.why || '').slice(0, 20), ...(Number.isInteger(u.status) ? { s: u.status } : {}) }))
  return list.length ? LINKS_NOTE + JSON.stringify(list) : null
}

// The reason a search's end gives for a note: when it searched and found
// nothing to read, or did not search a question whose answer may be out
// of date ('stale').
export function noteReason (done) {
  if (done && !done.searched && done.stale === true) return 'stale'
  return done?.searched && !done.sources?.length ? done.reason : null
}

// A source in the saved text: "1. [Title](https://...)". A title keeps its
// brackets escaped and an address its parentheses encoded, so the line reads
// back the same.
function sourceLine (s) {
  const title = s.title.replace(/[\\[\]]/g, '\\$&')
  const url = s.url.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/ /g, '%20')
  return `${s.n}. [${title}](${url})`
}

const SOURCE_LINE = /^(\d{1,2})\. \[((?:[^\\\]]|\\.){0,400})\]\((https?:\/\/[^\s()]{1,2048})\)$/
const SOURCES_HEAD = '\n\nSources:\n'

/**
 * An answer with its sources after it, as it is saved and copied. A
 * "Sources:" list the model wrote itself at the end of its answer stays the
 * model's words: read back as it came (splitSources), it would show pages
 * PeerSky never opened as the answer's sources. A blank line after its
 * heading keeps it a list in the answer.
 */
export function withSources (answer, sources) {
  let text = String(answer ?? '').trimEnd()
  if (splitSources(text).sources.length) {
    const at = text.lastIndexOf(SOURCES_HEAD)
    text = text.slice(0, at) + SOURCES_HEAD + '\n' + text.slice(at + SOURCES_HEAD.length)
  }
  const list = cleanSources(sources)
  if (!list.length) return text
  return `${text}${SOURCES_HEAD}${list.map(sourceLine).join('\n')}`
}

/**
 * A saved answer back as { answer, sources }: the sources come from a
 * "Sources:" list at its end, when every line of it reads as one.
 */
export function splitSources (text) {
  const s = String(text ?? '')
  const at = s.lastIndexOf(SOURCES_HEAD)
  if (at < 0) return { answer: s, sources: [] }
  const lines = s.slice(at + SOURCES_HEAD.length).split('\n')
  if (!lines.length || lines.length > MAX_SOURCES) return { answer: s, sources: [] }
  const parsed = []
  for (const line of lines) {
    const m = SOURCE_LINE.exec(line)
    if (!m) return { answer: s, sources: [] }
    parsed.push({ n: Number(m[1]), title: m[2].replace(/\\(.)/g, '$1'), url: m[3] })
  }
  const sources = cleanSources(parsed)
  if (sources.length !== parsed.length) return { answer: s, sources: [] }
  return { answer: s.slice(0, at), sources }
}

const CITE = /\[(\d{1,2}(?:[ \t]*[,;][ \t]*\d{1,2}){0,9})\]/g

/**
 * Text split around citations: [{ text }] and [{ n }], for the numbers
 * `has(n)` says exist. "[1, 2]" is two. Others stay text.
 */
export function citationParts (text, has) {
  const s = String(text ?? '')
  const parts = []
  let last = 0
  for (const m of s.matchAll(CITE)) {
    const numbers = m[1].split(/[ \t]*[,;][ \t]*/).map(Number)
    if (!numbers.every((n) => has(n))) continue
    if (m.index > last) parts.push({ text: s.slice(last, m.index) })
    for (const n of numbers) parts.push({ n })
    last = m.index + m[0].length
  }
  if (last < s.length) parts.push({ text: s.slice(last) })
  return parts
}

// Nothing in these is a citation: code, and links the answer made itself.
const SKIP = new Set(['CODE', 'PRE', 'A', 'BUTTON', 'SCRIPT', 'STYLE', 'TEXTAREA'])

function citeLink (s, doc) {
  const a = doc.createElement('a')
  a.className = 'cite'
  a.setAttribute('href', s.url)
  a.setAttribute('target', '_blank')
  a.setAttribute('rel', 'noopener noreferrer')
  a.setAttribute('title', `${s.title} (${s.host})`)
  a.setAttribute('aria-label', `Source ${s.n}: ${s.title}`)
  a.appendChild(doc.createTextNode(String(s.n)))
  return a
}

/**
 * Turns [n] in rendered text into small links to source n, in place. Only
 * numbers of sources there are, never inside code or a link. Built from
 * nodes: no markup from the answer or a page goes in.
 * @returns {number} How many it linked.
 */
export function linkCitations (root, sources, doc) {
  const byN = new Map(cleanSources(sources).map((s) => [s.n, s]))
  if (!byN.size || !root) return 0
  let count = 0
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) {
        const text = child.nodeValue
        if (!text || !text.includes('[')) continue
        const parts = citationParts(text, (n) => byN.has(n))
        if (!parts.some((p) => p.n)) continue
        for (const p of parts) {
          node.insertBefore(p.n ? citeLink(byN.get(p.n), doc) : doc.createTextNode(p.text), child)
          if (p.n) count++
        }
        node.removeChild(child)
      } else if (child.nodeType === 1 && !SKIP.has(String(child.tagName).toUpperCase())) {
        walk(child)
      }
    }
  }
  walk(root)
  return count
}

// A hue for a site's letter badge, the same for the same site every time.
export function hueOf (host) {
  let h = 0
  for (const ch of String(host || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0
  return h % 360
}

/**
 * The sources above an answer, as a row of small cards: the site's first
 * letter on a colored badge, the site, the source's number, and its title.
 * Each opens in a new tab. Nothing is loaded from a source: the site's icon
 * comes later from PeerSky as a data: URL (showIcons).
 */
export function sourcesList (sources, doc) {
  const list = cleanSources(sources)
  const box = doc.createElement('div')
  box.className = 'msg-sources'
  const head = doc.createElement('div')
  head.className = 'sources-head'
  head.appendChild(doc.createTextNode(list.length === 1 ? '1 source' : `${list.length} sources`))
  box.appendChild(head)
  const row = doc.createElement('div')
  row.className = 'sources-row'
  row.setAttribute('role', 'list')
  row.setAttribute('aria-label', 'Sources')
  for (const s of list) {
    const a = doc.createElement('a')
    a.className = 'source-card'
    a.setAttribute('role', 'listitem')
    a.setAttribute('href', s.url)
    a.setAttribute('target', '_blank')
    a.setAttribute('rel', 'noopener noreferrer')
    a.setAttribute('title', `${s.title}\n${s.url}`)
    a.setAttribute('aria-label', `Source ${s.n}: ${s.title}, ${s.host}`)
    const top = doc.createElement('span')
    top.className = 'source-top'
    const badge = doc.createElement('span')
    badge.className = 'source-badge'
    badge.setAttribute('aria-hidden', 'true')
    badge.setAttribute('data-host', s.host)
    badge.style?.setProperty?.('--hue', String(hueOf(s.host)))
    badge.appendChild(doc.createTextNode((s.host[0] || '?').toUpperCase()))
    const host = doc.createElement('span')
    host.className = 'source-host'
    host.appendChild(doc.createTextNode(s.host))
    const n = doc.createElement('span')
    n.className = 'source-n'
    n.appendChild(doc.createTextNode(String(s.n)))
    top.appendChild(badge)
    top.appendChild(host)
    top.appendChild(n)
    const title = doc.createElement('span')
    title.className = 'source-title'
    title.appendChild(doc.createTextNode(s.title))
    a.appendChild(top)
    a.appendChild(title)
    row.appendChild(a)
  }
  box.appendChild(row)
  return box
}

// A site icon as PeerSky hands it over: a raster picture as a data: URL.
const ICON_URL = /^data:image\/(?:png|x-icon|gif|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/
const MAX_ICON_URL = 48 * 1024

export function isIconUrl (value) {
  return typeof value === 'string' && value.length <= MAX_ICON_URL && ICON_URL.test(value)
}

/** The hosts of the sources shown under `root`, each once. */
export function sourceHosts (root) {
  const hosts = []
  for (const badge of root?.querySelectorAll?.('.source-badge[data-host]') || []) {
    const host = badge.getAttribute('data-host')
    if (host && !hosts.includes(host)) hosts.push(host)
  }
  return hosts
}

/**
 * Puts each site's icon in its badge, in place of the letter. icons is
 * { host: data URL or null }; anything that is not a raster data: URL
 * keeps the letter.
 * @returns {number} How many it put in.
 */
export function showIcons (root, icons, doc) {
  let count = 0
  for (const badge of root?.querySelectorAll?.('.source-badge[data-host]') || []) {
    const src = icons?.[badge.getAttribute('data-host')]
    if (!isIconUrl(src) || badge.querySelector?.('img')) continue
    const img = doc.createElement('img')
    img.setAttribute('alt', '')
    img.setAttribute('src', src)
    img.setAttribute('width', '16')
    img.setAttribute('height', '16')
    // A picture the page cannot draw falls back to the letter.
    img.addEventListener?.('error', () => { img.remove(); badge.classList?.remove('icon') })
    badge.textContent = ''
    badge.appendChild(img)
    badge.classList?.add('icon')
    count++
  }
  return count
}

// A map as PeerSky hands it over, or null: tiles as PNG data: URLs, the
// link to DuckDuckGo Maps, numbers in range.
const TILE_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/
const MAP_LINK = /^https:\/\/duckduckgo\.com\/\?q=[^\s"<>]{1,600}&iaxm=maps$/
const COPYRIGHT = 'https://www.openstreetmap.org/copyright'

export const MAP_FAILED = 'The map could not be loaded from OpenStreetMap.'

/**
 * What a chat keeps of an answer's map: the place and its link, and the id
 * its tiles are kept under on this computer (media.js), or null.
 */
export function mapRecord (value) {
  if (!value || typeof value !== 'object') return null
  if (typeof value.link !== 'string' || !MAP_LINK.test(value.link)) return null
  const name = plain(value.name, 120)
  if (!name) return null
  const out = { name, link: value.link }
  if (typeof value.id === 'string' && /^[a-z0-9-]{4,40}$/.test(value.id)) out.id = value.id
  return out
}

export function cleanMap (map) {
  if (!map || typeof map !== 'object') return null
  if (typeof map.link !== 'string' || !MAP_LINK.test(map.link)) return null
  // OpenStreetMap could not be reached, or the tiles kept with a chat are
  // gone: the place and its link to the full map, no picture.
  if (map.failed === 'place' || map.failed === 'tiles' || map.failed === 'gone') {
    const name = plain(map.name, 120) || plain(map.place, 120)
    return name ? { link: map.link, name, label: plain(map.label, 300), failed: map.failed, tiles: [] } : null
  }
  const width = Number(map.width)
  const height = Number(map.height)
  if (!(width >= 64 && width <= 512 && height >= 64 && height <= 256)) return null
  const tiles = (Array.isArray(map.tiles) ? map.tiles : []).slice(0, 6).filter((t) =>
    t && typeof t.src === 'string' && t.src.length <= 400 * 1024 && TILE_URL.test(t.src) &&
    Number.isFinite(t.left) && Number.isFinite(t.top) && Math.abs(t.left) <= 1024 && Math.abs(t.top) <= 1024)
  if (!tiles.length) return null
  const pin = { left: Number(map.pin?.left), top: Number(map.pin?.top) }
  if (!(pin.left >= 0 && pin.left <= width && pin.top >= 0 && pin.top <= height)) return null
  return {
    width,
    height,
    tiles: tiles.map((t) => ({ left: t.left, top: t.top, src: t.src })),
    pin,
    link: map.link,
    name: plain(map.name, 120) || plain(map.place, 120),
    label: plain(map.label, 300),
    attribution: '© OpenStreetMap contributors'
  }
}

/**
 * A small map above an answer: OpenStreetMap tiles with a pin, the place's
 * name, and "© OpenStreetMap contributors" linking to OpenStreetMap's
 * copyright page. Clicking the map opens DuckDuckGo Maps in a new tab.
 * The pictures are data: URLs from PeerSky: the page loads nothing.
 */
export function mapView (map, doc) {
  const m = cleanMap(map)
  if (!m) return null
  const box = doc.createElement('div')
  box.className = 'msg-map'
  if (m.failed) {
    // No picture of the map: one line, and the full map a click away.
    box.className = 'msg-map map-none'
    const link = doc.createElement('a')
    link.className = 'map-open'
    link.setAttribute('href', m.link)
    link.setAttribute('target', '_blank')
    link.setAttribute('rel', 'noopener noreferrer')
    link.appendChild(doc.createTextNode(`Open ${m.name} in DuckDuckGo Maps`))
    if (m.failed !== 'gone') box.appendChild(doc.createTextNode(MAP_FAILED + ' '))
    box.appendChild(link)
    return box
  }
  const view = doc.createElement('a')
  view.className = 'map-view'
  view.setAttribute('href', m.link)
  view.setAttribute('target', '_blank')
  view.setAttribute('rel', 'noopener noreferrer')
  view.setAttribute('title', `${m.label || m.name}\nOpen in DuckDuckGo Maps`)
  view.setAttribute('aria-label', `Map of ${m.name}. Open in DuckDuckGo Maps`)
  view.style?.setProperty?.('--map-h', `${m.height}px`)
  // The tiles sit in a layer as wide as the map, centered, so a narrower
  // box still has the pin in its middle.
  const layer = doc.createElement('span')
  layer.className = 'map-layer'
  layer.style?.setProperty?.('--map-w', `${m.width}px`)
  for (const t of m.tiles) {
    const img = doc.createElement('img')
    img.className = 'map-tile'
    img.setAttribute('alt', '')
    img.setAttribute('src', t.src)
    img.setAttribute('width', '256')
    img.setAttribute('height', '256')
    img.style?.setProperty?.('left', `${t.left}px`)
    img.style?.setProperty?.('top', `${t.top}px`)
    layer.appendChild(img)
  }
  const pin = doc.createElement('span')
  pin.className = 'map-pin'
  pin.setAttribute('aria-hidden', 'true')
  pin.style?.setProperty?.('left', `${m.pin.left}px`)
  pin.style?.setProperty?.('top', `${m.pin.top}px`)
  layer.appendChild(pin)
  view.appendChild(layer)
  const name = doc.createElement('span')
  name.className = 'map-name'
  name.appendChild(doc.createTextNode(m.name))
  view.appendChild(name)
  const credit = doc.createElement('a')
  credit.className = 'map-credit'
  credit.setAttribute('href', COPYRIGHT)
  credit.setAttribute('target', '_blank')
  credit.setAttribute('rel', 'noopener noreferrer')
  credit.appendChild(doc.createTextNode(m.attribution))
  box.appendChild(view)
  box.appendChild(credit)
  return box
}
