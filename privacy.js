// What a question about privacy or security is answered from: the facts of
// PeerSky's privacy policy (PRIVACY.md), in a few plain lines, so a small
// model does not make up a company that keeps data. "How secure are you?"
// got "I do not store personal data indefinitely or share your information
// without your explicit consent", as if there were something to share.

// Asks about PeerSky or the AI and privacy, security or the person's data,
// not how to make something else secure or a privacy policy for a shop.
const WHO = '(?:you|peersky|p2p labs|ai chat|the ai|this (?:app|chat|browser))'
const YOURS = '(?:your|peersky\'s|p2p labs\')'
const MINE = '(?:my|our) (?:data|chats?|messages?|questions?|prompts?|notes?|information|info|history|memory|voice|files?|location)'
const ASKS = [
  new RegExp(`\\bhow (?:secure|safe|private) (?:are|is) (?:${WHO}|it|${MINE})\\b`, 'i'),
  new RegExp(`\\b(?:are|is) (?:${WHO}|${MINE})(?: [a-z]+)? (?:secure|safe|private|encrypted)\\b`, 'i'),
  new RegExp(`\\b(?:privacy|security|encrypt(?:ed|ion)?)\\b(?=.*\\b${WHO}\\b)|\\b(?:${WHO}|${YOURS})(?:\\s|\\b).*\\b(?:privacy|security|encrypt(?:ed|ion)?)\\b`, 'i'),
  new RegExp(`\\b(?:share|sell|collect|store|keep|save|see|read|track|log|send|upload|spy on)s?\\b[^?.!]{0,30}\\b${MINE}\\b`, 'i'),
  new RegExp(`\\b${MINE}\\b[^?.!]{0,30}\\b(?:safe|private|secure|shared|sold|collected|stored|kept|saved|sent|go|goes|end up)\\b`, 'i'),
  /\bwho (?:can|could) (?:see|read|access)\b/i,
  new RegExp(`\\b(?:do|does|will|can) (?:${WHO}|anyone)\\b[^?.!]{0,20}\\b(?:track|spy|collect|sell|share|store|log|listen)`, 'i')
]

/** Whether a question asks about privacy or security in PeerSky or the AI. */
export function asksPrivacy (question) {
  const text = String(question ?? '').normalize('NFKC').replace(/[‘’]/g, "'").slice(0, 600)
  if (/\b(?:write|draft|make|create)\b[^?.!]{0,30}\bpolicy\b/i.test(text)) return false
  return ASKS.some((re) => re.test(text))
}

/**
 * Whether a question stays on the person's own devices whatever the public
 * mesh's switch says: it carries a file or picture (of this message or an
 * earlier one in the chat), or lines from AI memory. PeerSky then never
 * plans it on a stranger's device (the main process's ownDevicesOnly).
 * @param {{ files?: boolean, memory?: boolean }} carries
 */
export function keepsOwn ({ files = false, memory = false } = {}) {
  return files === true || memory === true
}

/**
 * Whether a chat stays on the person's own devices for the rest of it: one
 * of its answers did (_own), or was given another device's memory, or one
 * of its questions came with files. Every later question sends those
 * answers along, and they tell of what they were given.
 * @param {Array<{ _own?: boolean, _memoryFrom?: string[], _attached?: object[] }>} chat
 */
export function keptOwn (chat) {
  return (Array.isArray(chat) ? chat : []).some(m => m?._own === true || m?._memoryFrom?.length > 0 || m?._attached?.length > 0)
}

/**
 * The facts to answer from, true for the way AI is set up.
 * @param {{ builtin?: boolean, publicMesh?: boolean }} setup builtin: PeerSky's
 *   own engine and AI mesh, rather than another server; publicMesh: questions
 *   may go to strangers' devices.
 */
export function privacyFacts ({ builtin = true, publicMesh = false } = {}) {
  const runs = !builtin
    ? '- Answers come from the AI server the person set in Settings, which sees what they ask.'
    : publicMesh
      ? "- AI runs on the person's own devices: on this computer, or on their other devices in their AI mesh, connected directly and encrypted. When two of their devices can't reach each other directly, a computer of theirs passes the chat along, still encrypted, and can't read it. The public mesh is on, so when their devices can't answer, a question can run on someone else's device. A question with their files, pictures, notes or AI memory stays on their own devices."
      : "- AI runs on the person's own devices: on this computer, or on their other devices in their AI mesh, connected directly and encrypted. When two of their devices can't reach each other directly, a computer of theirs passes the chat along, still encrypted, and can't read it."
  return [
    'This question is about privacy or security. Answer from these facts, in plain words:',
    '- P2P Labs, who make PeerSky, have no accounts, no analytics and no servers of their own. Nothing is collected, so there is nothing to share or sell.',
    "- Chats, AI memory, notes and models stay on the person's own devices. Notes go only to people they share them with.",
    runs,
    '- With web search on, only a question that needs the web goes to DuckDuckGo, with a few search words, and the pages it finds are opened like a visit. A place name goes to OpenStreetMap for a map. A VPN hides their IP address from them.',
    '- A link in a question is opened from this computer like a visit, without cookies, and the answer comes from that page. Nothing goes to DuckDuckGo for it.',
    // Told not to talk about consent, Qwen3.5 0.8B said it works "without
    // consent": it is told what to say instead.
    '- Say plainly that nothing is collected, so nothing can be shared.'
  ].join('\n')
}
