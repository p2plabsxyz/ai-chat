// AI turned off in PeerSky's Settings: PeerSky marks the page
// data-peersky-ai="off" and the page shows only a note (index.html). Turned
// on again, the page loads again, so the models, the chats and the welcome
// come back as they would on a fresh open. Nothing was going on meanwhile:
// PeerSky stopped any answer as AI went off.
export function isAiOff (root = document.documentElement) {
  return root?.dataset?.peerskyAi === 'off'
}

if (typeof document !== 'undefined') {
  let off = isAiOff()
  document.addEventListener('peersky-ai-change', () => {
    const now = isAiOff()
    if (off && !now) location.reload()
    off = now
  })
}
