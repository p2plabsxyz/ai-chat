// Voice mode asked to open something in PeerSky ("open P2PMD", "go to
// settings") or to change a setting ("turn on dark mode"): the voice assistant can't press buttons or open apps, so AI
// Chat says so in one short sentence and gives the steps, with a link to the
// page that opens it with a click (links.js). Read aloud, a link is read by
// its name, never its address. AI Chat answers this itself, the same way
// every time: a small model made up menus and buttons for it.

import { peerskyHref } from './links.js'

const GEAR = 'Or click the gear at the top right'

// The apps and pages, with the words people say for them, written without
// spaces ("p2p md" and "peer chat" as speech to text writes them; it often
// hears "Peer" as "Pure" or "Pier").
export const PLACES = Object.freeze([
  { name: 'P2PMD', says: ['p2pmd', 'p2pmarkdown', 'peertopeermarkdown', 'p2pmarkdownnotes'], url: 'peersky://p2p/p2pmd/', app: true },
  { name: 'PeerChat', says: ['peerchat', 'purechat', 'pierchat'], url: 'peersky://p2p/peerchat/', app: true },
  { name: 'PeerPad', says: ['peerpad', 'purepad', 'pierpad'], url: 'peersky://p2p/peerpad/', app: true },
  { name: 'PeerTunes', says: ['peertunes', 'puretunes', 'piertunes'], url: 'peersky://p2p/peertunes/', app: true },
  { name: 'Hyperdrive', says: ['hyperdrive'], url: 'peersky://p2p/hyperdrive/', app: true },
  { name: 'Wiki', says: ['wiki', 'peerskywiki'], url: 'peersky://p2p/wiki/', app: true },
  { name: 'P2P apps', says: ['p2papps', 'apps', 'peertopeerapps'], url: 'peersky://p2p/', other: 'Or click the house at the top left: your pinned apps are in the bar there.' },
  { name: 'AI settings', says: ['aisettings', 'llmsettings', 'aillmsettings', 'aiandllmsettings', 'voicesettings', 'modelsettings', 'aimeshsettings'], url: 'peersky://settings/llm', other: `${GEAR}, then pick AI / LLMs.` },
  { name: 'Settings', says: ['settings', 'peerskysettings', 'preferences'], url: 'peersky://settings', other: `${GEAR}.` },
  { name: 'Appearance settings', says: ['appearancesettings', 'themesettings', 'appearance'], url: 'peersky://settings/appearance', other: `${GEAR}, then pick Appearance.` },
  { name: 'Search settings', says: ['searchsettings'], url: 'peersky://settings/search', other: `${GEAR}, then pick Search.` },
  { name: 'Tab settings', says: ['tabsettings', 'tabssettings'], url: 'peersky://settings/tabs', other: `${GEAR}, then pick Tabs.` },
  { name: 'Bookmarks', says: ['bookmarks', 'mybookmarks'], url: 'peersky://bookmarks', other: `${GEAR}, then pick Bookmarks.` },
  { name: 'History', says: ['history', 'browsinghistory', 'myhistory'], url: 'peersky://history', other: `${GEAR}, then pick History.` },
  { name: 'Downloads', says: ['downloads', 'mydownloads'], url: 'peersky://downloads', other: 'Or click the download arrow at the top right.' },
  { name: 'Extensions', says: ['extensions'], url: 'peersky://extensions', other: `${GEAR}, then pick Extensions.` },
  { name: 'Link Device', says: ['linkdevice', 'linkdevices'], url: 'peersky://backup', other: `${GEAR}, then pick Link Device.` },
  { name: 'BitTorrent', says: ['bittorrent', 'torrents', 'torrentmanager'], url: 'peersky://bt-manager', other: `${GEAR}, then pick BitTorrent.` },
  { name: 'the home page', says: ['homepage', 'home', 'peerskyhome'], url: 'peersky://home', other: 'Or click the house at the top left.' }
])

// "open", "go to", "take me to"..., with "can you", "please" and the like
// before it, and "for me", "please" and the like after.
const ASK = /^(?:(?:hey|hi|ok|okay|so|now|and|alright|peersky)[\s,]+)*(?:(?:can|could|would|will) you(?: please)? |please |i want(?: you)? to |i'd like to |i would like to |let's |let me )?(?:open|launch|start|run|show(?: me)?|go to|go into|take me to|bring up|pull up|switch to|navigate to|load|get me to)(?: up)? (.{1,60}?)(?:[\s,]+(?:for me|please|now|right now|in peersky|in a new tab|on peersky))*[\s.!?]*$/iu
// "turn on dark mode", "change the search engine": a setting, by its words.
const CHANGE = /^(?:(?:hey|hi|ok|okay|so|now|and|alright|peersky)[\s,]+)*(?:(?:can|could|would|will) you(?: please)? |please |i want(?: you)? to |i'd like to |i would like to |let's |let me )?(?:turn on|turn off|switch on|switch off|switch to|enable|disable|change|set|put on|use|make it) (.{1,60}?)[\s.!?]*$/iu
const SETTINGS = [
  [/\b(?:dark|light) (?:mode|theme)\b|\btheme\b|\bwallpaper\b/, 'Appearance settings'],
  [/\bsearch engine\b|\bdefault search\b/, 'Search settings'],
  [/\bvertical tabs\b|\btabs?\b/, 'Tab settings'],
  [/\b(?:ai|llm|model|voice|ai memory|memory|ai mesh|mesh)\b/, 'AI settings']
]
// Words around the name that do not change the place.
const AROUND = /^(?:the|my|a|an|peersky's|peersky)\s+|\s+(?:app|application|page|tab|window|screen|section)$/giu

function placeFor (target) {
  let words = String(target).toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim()
  for (let i = 0; i < 3; i++) words = words.replace(AROUND, '').trim()
  const said = words.replace(/[\s']+/g, '')
  return PLACES.find((place) => place.says.includes(said)) || null
}

/**
 * AI Chat's own answer to a spoken ask to open one of PeerSky's apps or
 * pages, as markdown with a link, or '' when the words ask something else.
 * @param {string} question What the person said.
 */
export function openAnswer (question) {
  const text = String(question ?? '').normalize('NFKC').replace(/[‘’`´]/g, "'").replace(/\s+/g, ' ').trim()
  if (!text || text.length > 120) return ''
  const m = ASK.exec(text)
  let place = m && placeFor(m[1])
  let what = place?.app ? 'apps' : 'pages'
  const change = !place && CHANGE.exec(text)
  if (change) {
    const words = change[1].toLowerCase()
    const name = SETTINGS.find(([re]) => re.test(words))?.[1]
    place = name ? PLACES.find((p) => p.name === name) : null
    what = 'settings'
  }
  if (!place || !peerskyHref(place.url)) return ''
  const verb = what === 'settings' ? 'change' : 'open'
  const it = /settings$/i.test(place.name) || /^(?:bookmarks|downloads|extensions)$/i.test(place.name) ? 'them' : 'it'
  const other = place.other || 'Or find it on the [P2P apps](peersky://p2p/) page.'
  return `As a voice assistant, I can't ${verb} ${what} for you. Here's how:\n\n1. Click [${place.name}](${place.url}) to open ${it} in a new tab.\n2. ${other}`
}
