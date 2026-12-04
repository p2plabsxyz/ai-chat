// Agents: the words AI Chat says about them, and the small rules behind
// its screens. An agent is a helper the person makes and comes back to: it
// keeps its instructions, reads what it was given, and asks before it
// changes anything. PeerSky runs agents (their tools, the asking, where
// they are kept); this page shows them. The same words are on the phone.
//
// No DOM here, so tests run it as it is (test/llm/ai-chat-agents.test.js).

export const WORDS = Object.freeze({
  section: 'Agents',
  newAgent: 'New agent',
  editAgent: 'Edit agent',
  addInvite: 'Add from an invite',
  empty: 'Make a helper for a job you come back to. It keeps its instructions, reads what you give it, and asks before it changes anything.',
  fromChat: 'Make an agent from this chat',
  own: 'Agents run on your own devices. They never use the public mesh.',
  weak: 'Only a small model is available. This agent may not work well.',
  noModel: 'No model in your mesh can use tools. Add a bigger one in Settings.',
  noModelHere: 'This device has no model that can use tools.',
  noModelYet: 'There is no model on your devices yet. Get one in Settings.',
  notBuiltin: 'Agents run on PeerSky\'s built-in engine. Choose it in Settings > AI / LLMs.',
  allow: 'Allow',
  deny: 'Don\'t allow',
  again: 'It may have done this already before PeerSky closed. Do it again?',
  saidNo: 'You said no',
  notAsked: 'Not asked',
  notDone: 'What you did not allow was not done.',
  retry: 'Trying again on another device',
  stopped: 'It stopped before it finished.',
  goOn: 'Go on',
  share: 'Anyone with this invite can add this agent. It carries the name, picture, instructions, what it may do, starters and answer style. It never carries memory, notes, files or chats.',
  copy: 'Copy invite',
  copied: 'Copied',
  paste: 'Paste an invite',
  willAsk: 'Every change will ask you first.',
  badInvite: 'This is not an agent invite.',
  cutInvite: 'This invite is cut or too long.',
  forget: 'Forget what this agent remembers?',
  aboutMe: 'Use what PeerSky remembers about me',
  aboutMeHint: 'What you said in other chats and on your other devices. What you tell this agent is remembered there too.',
  inviteMemory: 'It does not use what PeerSky remembers about you until you turn that on.',
  remove: 'Delete this agent, its chats and what it remembers?',
  incognito: 'Agents are not kept in an incognito window.',
  newChat: 'New chat',
  // An agent chat that asks to change something while another is shown.
  waiting: 'Waiting for you'
})

// What an agent may do, in the editor's order and words.
export const SWITCHES = Object.freeze([
  ['webSearch', 'Search the web'],
  ['readPages', 'Read web pages'],
  ['readNotes', 'Read your notes'],
  ['writeNotes', 'Write your notes'],
  ['openTabs', 'Open tabs']
])

export const STYLES = Object.freeze([
  ['none', 'No preference'],
  ['short', 'Short'],
  ['detailed', 'Detailed'],
  ['table', 'A table'],
  ['custom', 'Your own']
])

// The starting agents, said in the page's own words by their id.
export const STARTING = Object.freeze({
  researcher: 'Finds things on the web and reads the pages. Asks before it writes what it found to a note.',
  'notes-helper': 'Reads and edits your notes. Asks before every change.'
})

// Pictures to pick from. Any one emoji can be typed too.
export const EMOJI = Object.freeze(['🤖', '📚', '🔎', '📝', '🗂️', '🧭', '💡', '📅', '🧪', '🛒', '✈️', '🍳', '💬', '🎧', '🌱', '⭐'])

const MAX_SHOWN = 60

// Not control characters, nor the ones that hide or turn text around.
function shown (character) {
  const code = character.codePointAt(0)
  return !(code < 0x20 || (code >= 0x7f && code <= 0x9f) || (code >= 0x200b && code <= 0x200f) || (code >= 0x202a && code <= 0x202e) || (code >= 0x2060 && code <= 0x2069) || code === 0xfeff)
}

/** A name, a host or a query for one line: plain, and cut with "…". */
export function short (text, max = MAX_SHOWN) {
  const clean = Array.from(String(text ?? '').slice(0, max * 8)).map((c) => (shown(c) ? c : ' ')).join('').replace(/\s+/g, ' ').trim()
  const characters = Array.from(clean)
  return characters.length > max ? characters.slice(0, max - 1).join('') + '…' : clean
}

function lines (n) {
  return n === 1 ? 'a line' : `${n} lines`
}

function count (value) {
  return Number.isInteger(value) && value > 0 ? value : 1
}

// "1 line", "40 lines": how long a note or a file is.
function counted (value) {
  return lines(count(value)).replace(/^a line$/, '1 line')
}

// A file's place in a drive, or its name when it was dropped on the agent.
function place (step) {
  const path = short(String(step.path || '').replace(/^\//, ''), 48) || 'a file'
  return path
}

// Whether a step's write makes a new note: a note that was not there.
function makes (step) {
  return step.mode === 'create' || (step.kind === 'write' && step.mode === undefined && step.exists === false)
}

/**
 * A step in plain words, from what PeerSky says of it ({ kind, status, and
 * the parts of its sentence }): "Searching for ...", "Read example.com",
 * "Wants to add 3 lines to Reading". status 'asking' is the "Wants to"
 * form; 'denied' is that with "You said no".
 */
export function stepLine (step) {
  const s = step && typeof step === 'object' ? step : {}
  const status = typeof s.status === 'string' ? s.status : 'running'
  const host = short(s.host || s.url, 48) || 'a page'
  const name = short(s.name, 48) || 'a note'
  const file = short(s.path, 48) || 'a file'
  const n = count(s.lines)
  // What it wants, what it is doing, what it did, and what it could not.
  let wants, doing, did, failed
  switch (s.kind) {
    case 'search': {
      const query = short(s.query, 48)
      wants = `Wants to search for ${query}`
      doing = `Searching for ${query}`
      did = `Searched for ${query}`
      failed = `Could not search for ${query}`
      break
    }
    case 'page':
      wants = `Wants to read ${host}`
      doing = `Reading ${host}`
      did = `Read ${host}`
      failed = `Could not read ${host}`
      break
    case 'notes':
      doing = 'Looking at your notes'
      did = 'Looked at your notes'
      failed = 'Could not look at your notes'
      break
    case 'note':
      doing = `Reading the note ${name}`
      did = `Read the note ${name}`
      failed = `No note named ${name}`
      break
    case 'file':
      doing = `Reading ${place(s)}`
      did = `Read ${place(s)}`
      failed = `Could not read ${place(s)}`
      break
    case 'append':
    case 'write':
      if (makes(s)) {
        wants = `Wants to make the note ${name}`
        doing = `Making the note ${name}`
        did = `Made the note ${name}`
      } else if (s.kind === 'write') {
        wants = `Wants to replace the note ${name}`
        doing = `Replacing the note ${name}`
        did = `Replaced the note ${name}`
      } else {
        wants = `Wants to add ${lines(n)} to ${name}`
        doing = `Adding ${lines(n)} to ${name}`
        did = `Added ${lines(n)} to ${name}`
      }
      failed = `Could not change the note ${name}`
      break
    case 'tab':
      wants = `Wants to open ${host}`
      doing = `Opening ${host}`
      did = `Opened ${host}`
      failed = `Could not open ${host}`
      break
    // A chat's folder (src/llm/folder/tools.js folderStep).
    case 'files':
      doing = 'Looking at the folder'
      did = 'Looked at the folder'
      failed = 'Could not look at the folder'
      break
    case 'read-file':
      doing = `Reading ${file}`
      did = `Read ${file}`
      failed = `Could not read ${file}`
      break
    case 'write-file':
      if (s.mode === 'replace') {
        wants = `Wants to replace ${file}`
        doing = `Replacing ${file}`
        did = `Replaced ${file}`
        failed = `Could not replace ${file}`
      } else {
        wants = `Wants to make ${file}`
        doing = `Making ${file}`
        did = `Made ${file}`
        failed = `Could not make ${file}`
      }
      break
    case 'edit-file':
      wants = `Wants to change ${file}`
      doing = `Changing ${file}`
      did = `Changed ${file}`
      failed = `Could not change ${file}`
      break
    case 'remove-file':
      wants = `Wants to move ${file} to the Trash`
      doing = `Moving ${file} to the Trash`
      did = `Moved ${file} to the Trash`
      failed = `Could not move ${file} to the Trash`
      break
    default:
      doing = 'Working'
      did = 'Did a step'
      failed = 'A step could not run'
  }
  if (status === 'asking') return wants || doing
  if (status === 'denied') return `${wants || doing} · ${WORDS.saidNo}`
  // A write that ran without asking, by the person's own "Don't ask".
  if (status === 'done') return s.unasked === true ? `${did} · ${WORDS.notAsked}` : did
  // A file's change that would change nothing (src/llm/folder/tools.js).
  if (status === 'failed' && s.error === 'ERR_SAME') return `${file} had that text already`
  if (status === 'failed') return failed
  if (status === 'refused') return 'A step could not run'
  return doing
}

/**
 * What the person is asked before a change: { title, detail, text, address,
 * replaces, again }, and diff for a file's edit or lines put in the middle
 * of a note. title: the question. text:
 * all of the text that would be written, as it is. address: the whole
 * address of a tab or a page. replaces: a note's or a file's text is
 * replaced, said so it is not taken for adding. diff: the lines a file's
 * edit takes out ('-') and puts in ('+'), with some around them (' ').
 */
export function askWords (ask) {
  const p = ask?.preview && typeof ask.preview === 'object' ? ask.preview : {}
  const out = { title: '', detail: '', text: '', address: '', replaces: false, again: ask?.again === true }
  if (p.kind === 'file') {
    const file = short(p.path, 80) || 'a file'
    const folder = short(p.folder, 60)
    if (p.mode === 'create') {
      out.title = `Make ${file}?`
      out.detail = folder ? `A new file in ${folder}.` : ''
    } else if (p.mode === 'replace') {
      out.title = `Replace ${file}?`
      out.detail = `It has ${counted(p.before)} now and will have ${counted(p.after)}.`
      out.replaces = true
      out.flag = 'This replaces everything in the file.'
    } else if (p.mode === 'edit') {
      out.title = `Change ${file}?`
      out.detail = folder ? `In ${folder}.` : ''
    } else if (p.mode === 'remove') {
      out.title = `Move ${file} to the Trash?`
      out.detail = 'You can put it back from the Trash.'
    } else out.title = 'Allow this step?'
    if (Array.isArray(p.diff)) out.diff = p.diff.filter((line) => typeof line === 'string')
    else if (typeof p.text === 'string') out.text = p.text
  } else if (p.kind === 'note') {
    const name = short(p.name, 80) || 'a note'
    out.text = typeof p.text === 'string' ? p.text : ''
    if (p.mode === 'create') out.title = `Make the note ${name}?`
    else if (p.mode === 'replace') {
      out.title = `Replace the note ${name}?`
      out.detail = `It has ${counted(p.before)} now and will have ${counted(p.after)}.`
      out.replaces = true
      out.flag = 'This replaces everything in the note.'
    } else {
      out.title = `Add ${lines(count(p.lines))} to ${name}?`
      // Lines that go in the middle of the note: the line they go after,
      // and them, as in a file's change.
      if (typeof p.afterLine === 'string' && p.afterLine) out.diff = [' ' + p.afterLine, ...out.text.split('\n').map((line) => '+' + line)]
    }
  } else if (p.kind === 'tab') {
    out.title = 'Open this in a new tab?'
    out.address = typeof p.url === 'string' ? p.url : ''
  } else if (p.kind === 'page') {
    out.title = 'Read this page?'
    out.detail = 'The address did not come from you or from a page it read.'
    out.address = typeof p.url === 'string' ? p.url : ''
  } else if (p.kind === 'search') {
    // Words it has only from memory would go to the search site.
    const words = (Array.isArray(p.remembered) ? p.remembered : []).map((w) => short(w, 40)).filter(Boolean).slice(0, 8)
    out.title = 'Search the web for this?'
    out.detail = words.length ? `It has these words from what PeerSky remembers about you: ${words.join(', ')}.` : 'Some words come from what PeerSky remembers about you.'
    out.text = typeof p.query === 'string' ? p.query : ''
  } else {
    out.title = 'Allow this step?'
    out.text = JSON.stringify(p.args ?? p, null, 2).slice(0, 4000)
  }
  return out
}

/**
 * "From what Studio remembers": the line above an answer that used what
 * the person's other devices remember, as AI Chat says it. '' for none.
 */
export function memoryFromText (devices) {
  const names = (Array.isArray(devices) ? devices : []).filter((n) => typeof n === 'string' && n.trim()).slice(0, 4).map((n) => short(n, 40))
  return names.length ? `From what ${names.join(' and ')} remembers` : ''
}

/**
 * The line under an answer whose steps the person said no to, or '': a
 * small model sometimes says it did what was not allowed.
 */
export function deniedNote (steps) {
  return (Array.isArray(steps) ? steps : []).some((s) => s?.status === 'denied') ? WORDS.notDone : ''
}

/** What an agent will be able to do, in words, for an invite about to be added. */
export function mayDo (tools) {
  return SWITCHES.filter(([key]) => tools?.[key] === true).map(([, words]) => words)
}

/**
 * Whether an agent can change anything (write a note, open a tab), so an
 * invite says each change asks first. One that only answers or reads
 * changes nothing.
 */
export function canChange (tools) {
  return tools?.writeNotes === true || tools?.openTabs === true
}

/**
 * The note under an agent's name about the model it would run on, or '':
 * model is what PeerSky answered ({ ok, weak } or { ok: false, reason,
 * device, none }, none when there is no model at all yet).
 */
export function modelNote (model) {
  if (!model || typeof model !== 'object') return ''
  if (model.ok === true) return model.weak === true ? WORDS.weak : ''
  if (model.reason === 'not-builtin') return WORDS.notBuiltin
  if (model.reason === 'no-model' && model.none === true) return WORDS.noModelYet
  if (model.reason === 'no-model') return model.device === true ? WORDS.noModelHere : WORDS.noModel
  if (model.reason === 'unknown-model') return 'That model is not on your devices now. Choose another one.'
  return ''
}

/** A model's line in the editor: "Auto", a name, or "Only this device". */
export function modelLabel (model) {
  if (model?.kind === 'device') return 'Only this device'
  if (model?.kind === 'name') return short(model.name, 60)
  return 'Auto'
}

/** Why an agent could not be saved, for the field it is about. */
export function saveProblem (result) {
  if (!result || result.ok) return null
  if (result.reason === 'too-many') return { field: '', text: 'There are too many agents or files. Delete one first.' }
  if (result.reason === 'incognito') return { field: '', text: WORDS.incognito }
  if (result.reason === 'ai_off') return { field: '', text: 'AI is off.' }
  if (result.reason !== 'bad') return { field: '', text: 'The agent could not be saved.' }
  const field = String(result.field || '')
  const names = { name: 'name', instructions: 'instructions', picture: 'picture', starters: 'starter', style: 'answer style', knows: 'list of what it knows', model: 'model name' }
  const what = names[field] || 'agent'
  if (result.why === 'missing') return { field, text: `Give it a ${what}.` }
  if (result.why === 'too-long') return { field, text: `The ${what} ${field === 'instructions' ? 'are' : 'is'} too long${Number.isFinite(result.max) ? `: at most ${result.max} characters` : ''}.` }
  if (result.why === 'too-many') return { field, text: `Too many: at most ${Number.isFinite(result.max) ? result.max : 'a few'}.` }
  if (field === 'picture') return { field, text: 'The picture must be one emoji or an icon.' }
  if (field === 'knows') return { field, text: 'One of the things it knows cannot be used. A link must be a public web address.' }
  return { field, text: `The ${what} cannot be used.` }
}

/** A link typed into "Add a link", as an address, or '' when it is not one. */
export function linkOf (text) {
  const value = String(text ?? '').trim()
  if (!value || value.length > 2048) return ''
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.') ? url.href : ''
  } catch {
    return ''
  }
}

/** What an agent knows, as one chip's words: { icon, label, title }. */
export function knowsLabel (item) {
  if (item?.kind === 'note') return { icon: 'file-text', label: short(item.name, 40), title: `The note ${item.name}` }
  if (item?.kind === 'link') return { icon: 'globe', label: short(String(item.url).replace(/^https?:\/\/(www\.)?/, ''), 40), title: item.url }
  if (item?.kind === 'file') return { icon: 'paperclip', label: short(item.name, 40), title: `The file ${item.name}` }
  if (item?.kind === 'drive') return { icon: 'file-text', label: short(`${item.name}${item.path === '/' ? '' : item.path}`, 40), title: `${item.path} in the drive ${item.name}` }
  return { icon: 'file-text', label: '', title: '' }
}

/** "2m ago", as the chat list says it. */
export function ago (at, now = Date.now()) {
  const m = Math.floor((now - at) / 60000)
  if (!Number.isFinite(m) || m < 1) return 'just now'
  if (m < 60) return m + 'm ago'
  const h = Math.floor(m / 60)
  if (h < 24) return h + 'h ago'
  return Math.floor(h / 24) + 'd ago'
}

/**
 * The steps of an answer, each once by its id and in order, as events and a
 * saved chat give them: a later event of a step takes the earlier one's
 * place.
 */
export function mergeSteps (steps, next) {
  const list = Array.isArray(steps) ? steps.slice() : []
  if (!next || typeof next.id !== 'string') return list
  const at = list.findIndex((s) => s.id === next.id)
  if (at === -1) list.push(next)
  else list[at] = next
  return list
}

/**
 * An agent's chats as its list shows them, newest first: the ones PeerSky
 * keeps, and the ones sent from this page that it does not list yet. A
 * message sent is in its chat at once, not once the answer has come.
 * running: [{ id, title, at }].
 */
export function sideChats (kept, running = []) {
  const list = (Array.isArray(kept) ? kept : []).filter((c) => c && typeof c.id === 'string')
  const ids = new Set(list.map((c) => c.id))
  for (const chat of Array.isArray(running) ? running : []) {
    if (!chat || typeof chat.id !== 'string' || ids.has(chat.id)) continue
    ids.add(chat.id)
    list.push({ id: chat.id, title: String(chat.title || ''), at: Number.isFinite(chat.at) ? chat.at : 0 })
  }
  return list.sort((a, b) => (b.at || 0) - (a.at || 0))
}

/** A new chat's id, as AI Chat makes them. */
export function newChatId () {
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

/**
 * Where an agent chat's draft is kept (store.js). An agent's new chat, not
 * sent yet, keeps it by its agent (newChatDraft): its own id is made again
 * after PeerSky starts, and the draft was lost with it. fresh: agent id ->
 * its new chat.
 */
export function draftKey (fresh, chatId) {
  for (const [agentId, id] of fresh) if (id === chatId) return newChatDraft(agentId)
  return chatId
}

export function newChatDraft (agentId) {
  return `agent-new-${agentId}`.slice(0, 64)
}

/**
 * The prompt box after a click on a starter, as on the phone: the starter
 * with what the person typed after it, never lost. A box that starts with
 * the starter already stays as it is. An empty one gets the starter and a
 * space to go on typing, unless it ends a sentence.
 */
export function withStarter (typed, starter) {
  const kept = String(typed ?? '').trim()
  if (!kept) return starter + (/[.?!]$/.test(starter) ? '' : ' ')
  return kept.startsWith(starter) ? typed : `${starter} ${kept}`
}

/** An empty agent, as the editor opens on New agent. */
export function blankAgent () {
  return {
    name: '',
    picture: '🤖',
    instructions: '',
    knows: [],
    tools: { webSearch: false, readPages: false, readNotes: false, writeNotes: false, openTabs: false },
    ask: { writeNotes: 'ask' },
    model: { kind: 'auto' },
    memory: true,
    aboutMe: true,
    starters: [],
    style: { kind: 'none', text: '' }
  }
}
