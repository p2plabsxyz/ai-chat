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
// A question about what was done last: the newest entries answer it. "What
// was the last thing we worked on in P2PMD?" got nothing of P2PMD's, since
// its notes rarely say "P2PMD", and the model said it had no access to them.
// Only the person's own work: "the latest news" or "the last time Spain
// won" are not about it.
const RECENT = new RegExp([
  '\\blast (?:thing|one)s? (?:we|i|you)\\b',
  '\\b(?:my|our|the) (?:last|latest|newest|most recent|recent)(?: [\\p{L}\\p{N}]+)? (?:note|chat|edit|change|session|conversation|question|prompt|draft|doc|document|work)s?\\b',
  '\\blast time (?:we|i|you)\\b',
  '\\b(?:we|i|you)(?: have| had)?(?: been)? work(?:ed|ing)? on\\b',
  '\\bwhat (?:did|have) (?:we|i) (?:do|done|make|made|write|written|wrote|ask|asked)\\b'
].join('|'), 'iu')
// PeerSky's apps that keep their work with AI in memory, by the words that
// name them (speech to text writes "P2P MD", "Peer Pad").
export const MEMORY_APPS = Object.freeze([
  { appId: 'p2pmd', name: 'P2PMD', says: /\bp2p ?md\b|\bp2p markdown\b|\bpeer[- ]to[- ]peer markdown\b/i },
  { appId: 'peerpad', name: 'PeerPad', says: /\b(?:peer|pure|pier) ?pad\b/i },
  { appId: 'ai-chat', name: 'AI Chat', says: /\bai chat\b/i }
])

/** Whether a question asks about the person's last work ("what did I write last?"). */
export function asksRecent (question) {
  return RECENT.test(String(question || '').slice(0, 4000))
}

/** The apps a question names, by their memory id: ['p2pmd'] for "what did we write in P2PMD?". */
export function appsAsked (question) {
  const text = String(question || '').slice(0, 4000)
  return MEMORY_APPS.filter((app) => app.says.test(text)).map((app) => app.appId)
}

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
 * One that names an app (P2PMD, PeerPad, AI Chat) or asks about the last or
 * latest work gets the newest exchanges of that app, or of all, first.
 * @param {Array<{ appId: string, sessionId?: string, role: string, content: string, ts?: string }>} entries Oldest first.
 * @param {string} question
 * @param {{ room?: number, sessionId?: string }} [limits] room: the most
 *   characters to give; sessionId: the chat being answered, whose entries
 *   are in it already and are left out.
 */
export function memoryContext (entries, question, { room = RELEVANT_CHARS, sessionId = '' } = {}) {
  if (!Array.isArray(entries) || !entries.length) return ''
  const text = String(question || '')
  const asked = topicWords(text.slice(0, 4000))
  const back = POINTS_BACK.test(text)
  const apps = appsAsked(text)
  const recent = RECENT.test(text.slice(0, 4000))
  if (!asked.size && !back && !apps.length && !recent) return ''
  // A prompt and its answer, as one: they share their time.
  const groups = new Map()
  entries.forEach((entry, index) => {
    if (!entry || typeof entry.content !== 'string' || entry.role === 'system') return
    if (sessionId && entry.sessionId === sessionId) return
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
  // The newest of the apps named, or of all for a question about the last
  // work, come before the closest.
  const all = [...groups.values()]
  const appOf = (group) => group.entries[0]?.appId
  const newest = apps.length ? all.filter((group) => apps.includes(appOf(group))) : recent ? all : []
  const latest = newest.slice(-RELEVANT_EXCHANGES).reverse()
  if (!picked.length && !latest.length && back) {
    const last = all.at(-1)
    if (last) picked.push({ group: last, shared: 0 })
  }
  if (!picked.length && !latest.length) return ''
  // The closest first, then the newest; shown oldest first.
  const closest = picked
    .sort((a, b) => b.shared - a.shared || b.group.index - a.group.index)
    .map((p) => p.group)
  const kept = [...new Set([...latest, ...closest])]
    .slice(0, RELEVANT_EXCHANGES)
    .sort((a, b) => a.index - b.index)
    .map((group) => ({ group }))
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
  // Asked about the last work: what it was, said plainly, and only that.
  // Given as lines, newest last, Qwen3.5 0.8B named the newest in 0 of 9
  // answers; with the older ones after it, in 4 of 12; alone, in 12 of 12.
  if (recent && latest.length) return lastWork(all, apps, max)
  return "\n\nFrom the person's earlier chats in PeerSky, picked for this question. Use them only if the question needs them:\n" + lines.join('\n')
}

// The app an entry is from, by its name.
function appName (appId) {
  return MEMORY_APPS.find((app) => app.appId === appId)?.name || 'PeerSky'
}

function quoted (text, max) {
  const one = String(text || '').replace(/\s+/g, ' ').trim()
  return '"' + (one.length > max ? one.slice(0, max - 1).trimEnd() + '…' : one) + '"'
}

// "What the person last did with AI in P2PMD ... on 2026-11-22 05:57: they
// asked "..." and the AI wrote "...".", from the newest work of the apps
// asked about, or of all. A prompt and the answer right after it in the
// same chat are one piece of work.
function lastWork (groups, apps, max) {
  const works = []
  for (const group of groups) {
    const appId = group.entries[0]?.appId
    if (apps.length && !apps.includes(appId)) continue
    const ask = group.entries.find((e) => e.role === 'user')
    const wrote = group.entries.find((e) => e.role === 'assistant')
    const prev = works.at(-1)
    if (!ask && wrote && prev && !prev.wrote && prev.appId === appId && prev.sessionId === group.entries[0]?.sessionId) {
      prev.wrote = wrote.content
      continue
    }
    works.push({ appId, sessionId: group.entries[0]?.sessionId, ts: String(group.entries[0]?.ts || ''), ask: ask?.content || '', wrote: wrote?.content || '' })
  }
  const last = works.at(-1)
  if (!last) return ''
  const where = apps.length ? apps.map(appName).join(' and ') : appName(last.appId)
  const when = (w) => w.ts.slice(0, 16).replace('T', ' ')
  let text = `What the person last did with AI in ${where}, from their memory${last.ts ? `, on ${when(last)}` : ''}: ` +
    (last.ask ? `they asked ${quoted(last.ask, 300)}` : 'the AI wrote') +
    (last.wrote ? `${last.ask ? ' and the AI wrote ' : ' '}${quoted(last.wrote, 400)}.` : '.')
  text = text.slice(0, Math.max(400, max))
  return `\n\n${text}\nWhen asked what they worked on, wrote or did last, answer with the most recent one, in a sentence or two.`
}

/**
 * The newest entries with an app's own newest added, each once, oldest
 * first: a question naming P2PMD gets P2PMD's work however many chats came
 * since.
 */
export function withAppEntries (recent, own) {
  const seen = new Set()
  const out = []
  for (const entry of [...(Array.isArray(recent) ? recent : []), ...(Array.isArray(own) ? own : [])]) {
    if (!entry || typeof entry !== 'object') continue
    const key = [entry.appId, entry.sessionId, entry.ts, entry.role, String(entry.content || '').length].join('\0')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(entry)
  }
  return out.sort((a, b) => String(a.ts || '').localeCompare(String(b.ts || '')))
}
