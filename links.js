// Links in AI Chat's answers to PeerSky's own pages (markdown.js). Only the
// pages below, by their plain address: an answer can carry what a web page
// said, so it may open nothing else of PeerSky's. They open in a new tab, as
// any link in an answer does.

export const PEERSKY_PAGES = Object.freeze([
  'peersky://p2p/',
  'peersky://p2p/ai-chat/',
  'peersky://p2p/p2pmd/',
  'peersky://p2p/peerchat/',
  'peersky://p2p/peerpad/',
  'peersky://p2p/peertunes/',
  'peersky://p2p/hyperdrive/',
  'peersky://p2p/wiki/',
  'peersky://settings',
  'peersky://settings/appearance',
  'peersky://settings/general',
  'peersky://settings/search',
  'peersky://settings/tabs',
  'peersky://settings/llm',
  'peersky://settings/p2p-data',
  'peersky://settings/about',
  'peersky://bookmarks',
  'peersky://history',
  'peersky://downloads',
  'peersky://extensions',
  'peersky://backup',
  'peersky://bt-manager',
  'peersky://home'
])

const BARE = new Map(PEERSKY_PAGES.map((page) => [page.replace(/\/+$/, ''), page]))

/**
 * The address of one of PeerSky's pages above, as it is listed, or null for
 * anything else. A slash at the end or not, in any case.
 */
export function peerskyHref (href) {
  const url = String(href ?? '').trim().toLowerCase()
  if (!url.startsWith('peersky://') || url.length > 64) return null
  return BARE.get(url.replace(/\/+$/, '')) || null
}

// A link to a maps service other than DuckDuckGo Maps or OpenStreetMap opens
// DuckDuckGo Maps for the same place instead: AI Chat points to private, open
// services (start.js SERVICES), and a small model can still write such a
// link, or a web page it read can. It is told by the address's shape, a
// "maps." host or a path that starts with /maps, never by whose it is. The
// place comes from the usual parts of such an address; without one, the
// link opens DuckDuckGo Maps itself.
const OWN_MAPS = /(?:^|\.)(?:duckduckgo\.com|openstreetmap\.org)$/
const PLACE_PARAMS = ['q', 'query', 'destination', 'daddr', 'address', 'where', 'text']
const FROM_PARAMS = ['origin', 'saddr']

function decoded (part) {
  try { return decodeURIComponent(part) } catch { return part }
}

function clean (text) {
  return String(text || '').replace(/\+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** DuckDuckGo Maps for the place a maps link names, or null when it is no such link. */
export function mapsHref (href) {
  let url
  try { url = new URL(String(href ?? '')) } catch { return null }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase()
  if (OWN_MAPS.test(host)) return null
  if (!host.startsWith('maps.') && !/^\/maps(?:\/|$)/i.test(url.pathname)) return null
  let place = ''
  let from = ''
  for (const key of PLACE_PARAMS) if (!place) place = clean(url.searchParams.get(key))
  for (const key of FROM_PARAMS) if (!from) from = clean(url.searchParams.get(key))
  if (!place) {
    const parts = url.pathname.split('/').filter(Boolean).map(decoded)
    const at = parts.findIndex((part) => /^(?:place|search|dir)$/i.test(part))
    const names = at >= 0 ? parts.slice(at + 1).filter((part) => !/^[@!]|^data=/.test(part)).map(clean).filter(Boolean) : []
    place = names.at(-1) || ''
    if (parts[at]?.toLowerCase() === 'dir' && names.length >= 2) from = names.at(-2)
  }
  const search = (place && from ? `${from} to ${place}` : place).slice(0, 200)
  return `https://duckduckgo.com/?q=${encodeURIComponent(search || 'maps')}&iaxm=maps`
}
