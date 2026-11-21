// What a question gets of memory: only the past prompts and answers that
// bear on it. Every recent entry used to go with every question, and a
// small model took it for the subject: "Help me pick a gift" was asked to
// choose between P2PMD and PeerChat, and a hiking checklist came back as a
// P2PMD release checklist. As PeerSky on the phone picks them
// (app/ai/ai-memory.mjs aiMemoryContextFor).

// At most this many exchanges (a prompt and its answer), this long.
export const RELEVANT_EXCHANGES = 4
export const RELEVANT_CHARS = 2400
const LINE_CHARS = 300
const MIN_WORD = 4
const MAX_TEXT = 120000

// Words too common to say what something is about, and words that say what
// is asked for rather than what it is about.
const COMMON = new Set(('about above after again against also among another because been before being below between both cannot could does doing down during each every from further have having here hers herself himself into itself just like more most much must myself never only other ought ours over same shall should some such than that their theirs them themselves then there these they this those through under until upon very want were what when where which while whom will with within without would your yours yourself note notes please thanks thank write make made using used need know think good great well really still even maybe sure okay answer question today tomorrow yesterday time thing things something anything everything nothing people person ' +
  'help pick choose give show tell list lists create build find explain describe idea ideas short simple quick easy best kind sort type plan plans start').split(' ').filter(Boolean))
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu
// A question that points back at what was said before.
const POINTS_BACK = /\b(?:remember|recall|earlier|last time|previous(?:ly)?|you (?:said|told|wrote|suggested|gave)|i (?:said|told you|asked|wrote|mentioned)|we (?:talked|discussed|spoke)|what did (?:i|you|we))\b/i

// The words that can say what a text is about, each once, with whether it
// is a name: capitalized inside a sentence ("Kyoto"), or with a digit in it
// ("P2PMD").
function topicWords (text) {
  const out = new Map()
  const value = String(text || '').slice(0, MAX_TEXT)
  for (const match of value.matchAll(WORD)) {
    const raw = match[0].replace(/['’-]+$/, '')
    const word = raw.toLowerCase()
    if (word.length < MIN_WORD || COMMON.has(word) || /^\d+$/.test(word)) continue
    const before = value.slice(Math.max(0, value.lastIndexOf('\n', match.index - 1) + 1), match.index)
    const opening = /^\s*(?:[-*+#>]+\s*|\d+[.)]\s*)*$/.test(before) || /[.!?:]\s*$/.test(before)
    const name = (raw !== word && !opening) || /\d/.test(word)
    const stem = word.length > 4 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word
    if (!out.has(stem) || name) out.set(stem, { name: name || out.get(stem)?.name === true })
  }
  return out
}

/**
 * The memory that bears on a question, as context for the system prompt,
 * or '' when none does. An exchange counts when it shares two words that
 * say what it is about with the question, or one name ("Kyoto", "P2PMD"),
 * or one word when the question points back ("what did I say about...").
 * A question that points back with no such words gets the newest exchange.
 * @param {Array<{ appId: string, sessionId?: string, role: string, content: string, ts?: string }>} entries Oldest first.
 * @param {string} question
 * @param {{ room?: number }} [limits] room: the most characters to give.
 */
export function memoryContext (entries, question, { room = RELEVANT_CHARS } = {}) {
  if (!Array.isArray(entries) || !entries.length) return ''
  const text = String(question || '')
  const asked = topicWords(text.slice(0, 4000))
  const back = POINTS_BACK.test(text)
  if (!asked.size && !back) return ''
  // A prompt and its answer, as one: they share their time.
  const groups = new Map()
  entries.forEach((entry, index) => {
    if (!entry || typeof entry.content !== 'string' || entry.role === 'system') return
    const key = `${entry.appId}\0${entry.sessionId || ''}\0${entry.ts || index}`
    const group = groups.get(key) || { entries: [], index, text: '' }
    group.entries.push(entry)
    group.text += '\n' + entry.content.slice(0, MAX_TEXT)
    groups.set(key, group)
  })
  const picked = []
  for (const group of groups.values()) {
    let shared = 0
    let name = false
    for (const word of topicWords(group.text).keys()) {
      if (!asked.has(word)) continue
      shared++
      if (asked.get(word).name) name = true
    }
    if (shared >= 2 || name || (back && shared >= 1)) picked.push({ group, shared })
  }
  if (!picked.length && back) {
    const newest = [...groups.values()].pop()
    if (newest) picked.push({ group: newest, shared: 0 })
  }
  if (!picked.length) return ''
  // The closest first, then the newest; shown oldest first.
  const kept = picked
    .sort((a, b) => b.shared - a.shared || b.group.index - a.group.index)
    .slice(0, RELEVANT_EXCHANGES)
    .sort((a, b) => a.group.index - b.group.index)
  const max = Math.min(RELEVANT_CHARS, Math.max(0, room))
  const lines = []
  let used = 0
  for (const { group } of kept) {
    for (const e of group.entries) {
      const line = '[' + e.appId + ' ' + String(e.ts || '').slice(0, 16) + '] ' + e.role + ': ' + e.content.slice(0, LINE_CHARS)
      if (used + line.length > max) break
      lines.push(line)
      used += line.length + 1
    }
  }
  if (!lines.length) return ''
  return "\n\nFrom the person's earlier chats in PeerSky, picked for this question. Use them only if the question needs them:\n" + lines.join('\n')
}
