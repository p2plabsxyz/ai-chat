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
