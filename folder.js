// A folder on this computer that a chat may work in (desktop only): the path
// a person named in a message, and what AI Chat says when it cannot use
// one. PeerSky checks the path and asks the person before anything is
// opened (src/llm/folder/ipc.js); this only tells whether to ask it.
//
// No DOM here, so tests run it as it is (test/llm/folder.test.js).

import { short } from './agents.js'

// A path as people write one: from the disk's root, from the home folder
// (~/), or a Windows drive, at the start of a word. Quoted, it may have
// spaces in it. An address (https://...) is not one, nor "and/or".
const QUOTED = /(["'`])((?:~[\\/]|\/(?=[^\s/])|[A-Za-z]:[\\/])[^"'`\n]{0,1023})\1/
const BARE = /(?:^|[\s([{<,;:])((?:~[\\/]|\/(?=[^\s/])|[A-Za-z]:[\\/])[^\s"'`<>|]{0,1023})/

/** The first path in a message, as written, or ''. Code blocks are skipped. */
export function folderIn (text) {
  const plain = String(text ?? '').slice(0, 16000).replace(/```[\s\S]*?(?:```|$)/g, ' ')
  const quoted = QUOTED.exec(plain)
  const bare = BARE.exec(plain)
  const found = quoted && (!bare || quoted.index <= bare.index) ? quoted[2] : bare ? bare[1] : ''
  // Not the full stop after it, nor a line and column as a log gives them.
  return found.replace(/[.,;:!?)\]}>'"…]+$/, '').replace(/:\d+(?::\d+)?$/, '')
}

// An ask begins with what to do, after a word or two such as "please" or
// "can you": "how do I save a file in Python?" and "write a function that
// saves a file" ask for no file here.
const LEAD = String.raw`^\s*(?:(?:please|pls|ok|okay|now|then|and|also|so|great|thanks|thank you|nice|cool|perfect|good|hey)\b[\s,.!]*)*(?:(?:can|could|would|will) you\s+|i (?:want|need|would like) you to\s+)?(?:please\s+|pls\s+)?`
const FILE_WORK = new RegExp(LEAD + String.raw`(?:save|write|put|store|place|create|make|add|export|copy|move|generate|build|edit|update|change|fix|rename|delete|remove|list|read|open|organi[sz]e|clean up|tidy|sort|work)\b(.*)`, 'is')
// Code that works with files, which is not an ask to work with them here:
// "write a function that saves a file to the desktop".
const CODE_ASK = /^\s*(?:(?:a|an|some)\s+)?(?:(?!(?:the|this|that|it)\b)[\w-]+\s+){0,2}?(?:function|script|program|class|method|code|snippet|query|regex|command|component|module)s?\s+(?:that|which|to|for)\b/i
const FILE_EXT = 'html?|css|jsx?|tsx?|mjs|py|md|txt|json|csv|svg|xml|ya?ml|sh|java|c|cpp|go|rs|rb|php|swift|kt'

// Folders of the home folder that people name in words, by their names
// there: "the sites folder on my desktop", "save it in Documents/notes",
// "to my Downloads", "on the desktop". The path goes through PeerSky's own
// check and question as a written one does (src/llm/folder/ipc.js), with ~
// for the home folder.
const PLACES = { desktop: 'Desktop', documents: 'Documents', downloads: 'Downloads', download: 'Downloads', pictures: 'Pictures', music: 'Music', movies: 'Movies', videos: 'Videos' }
const PLACE = '(desktop|documents|downloads?|pictures|music|movies|videos)'
const MY = '(?:(?:the|my|your)\\s+)?'
const WORD = '[\\p{L}\\p{N}_][\\p{L}\\p{N}_.-]{0,63}'
const NAME = `(?:"([^"\\n]{1,64})"|'([^'\\n]{1,64})'|“([^”\\n]{1,64})”|(?<![\\p{L}\\p{N}_.-])(${WORD}))`
const AT = '(?:on|in|inside|under|at|from)'
// Where a place word ends a place, not a word such as "desktop computer" or
// "the files app".
const ENDS = String.raw`(?=\s*(?:$|[.,;:!?)]|(?:folder|directory|and|then|as|please|too|so|now|thanks|thank you|with|called|named|for me)\b))`
// "Documents/notes", "desktop/sites/game".
const SLASHED = new RegExp(`(?<![\\p{L}\\p{N}_~./\\\\-])${PLACE}((?:[/\\\\]${WORD})+)`, 'iu')
// "the sites folder on my desktop", "a folder called sites in Documents".
const NAMED = new RegExp(`(?:\\b(?:folder|directory)\\s+(?:called|named)\\s+${NAME}|${NAME}\\s+(?:folder|directory))\\s+${AT}\\s+${MY}${PLACE}\\b`, 'iu')
// "on my desktop, in a folder called sites".
const AFTER = new RegExp(`\\b${AT}\\s+${MY}${PLACE}\\b,?\\s+(?:in|into|inside)\\s+(?:a|the|my)\\s+(?:folder|directory)\\s+(?:called|named)\\s+${NAME}`, 'iu')
// "to my Downloads", "on the desktop", "in the Documents folder".
const PLACE_ONLY = new RegExp(`\\b(?:on|in|to|into|onto|inside|under|at)\\s+${MY}${PLACE}${ENDS}`, 'iu')
// A folder to make: the folder it goes in is the one to ask about.
const NEW_FOLDER = /\b(?:make|create)\s+(?:(?:a|an)\s+)?(?:new\s+)?(?:folder|directory)\b/i
// Words before "folder" that name no folder: "save it in a new folder on my desktop".
const NOT_NAMES = new Set(['a', 'an', 'the', 'my', 'your', 'our', 'its', 'their', 'this', 'that', 'same', 'new', 'one', 'some', 'any', 'in', 'on', 'to', 'into', 'at', 'it', 'file', 'files', 'folder', 'home', 'desktop', 'documents', 'downloads', 'download', 'pictures', 'music', 'movies', 'videos'])
const PLAIN_NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_ .-]*$/u

function nameOf (groups) {
  const name = groups.find((g) => typeof g === 'string')?.trim() || ''
  return name && !NOT_NAMES.has(name.toLowerCase()) ? name : ''
}

// "~/Desktop/sites" for a place and the names in it, each a plain name (no
// "..", nothing hidden), or '' for none. A file's name at the end stands
// for its folder: "save it as Desktop/game.html".
function homePath (place, names = []) {
  const parts = names.map((n) => n.trim().replace(/[.\s]+$/, '')).filter(Boolean)
  if (parts.length && new RegExp(`\\.(?:${FILE_EXT})$`, 'i').test(parts.at(-1))) parts.pop()
  if (parts.length > 8 || !parts.every((n) => PLAIN_NAME.test(n))) return ''
  return ['~', PLACES[place.toLowerCase()], ...parts].join('/')
}

function placeOf (sentence) {
  let m = SLASHED.exec(sentence)
  if (m) return homePath(m[1], m[2].split(/[/\\]/))
  m = NAMED.exec(sentence)
  if (m) {
    const name = NEW_FOLDER.test(sentence) ? '' : nameOf(m.slice(1, 9))
    return homePath(m[9], name ? [name] : [])
  }
  m = AFTER.exec(sentence)
  if (m) {
    const name = NEW_FOLDER.test(sentence) ? '' : nameOf(m.slice(2, 6))
    return homePath(m[1], name ? [name] : [])
  }
  m = PLACE_ONLY.exec(sentence)
  return m ? homePath(m[1]) : ''
}

// A message's sentences, its code left out.
function sentencesOf (text) {
  return String(text ?? '').slice(0, 4000).replace(/```[\s\S]*?(?:```|$)/g, ' ').split(/(?<=[.!?])\s+|\n+/)
}

/**
 * A folder of the home folder named in words, in an ask to work with files
 * there, as a path from the home folder ("~/Desktop/sites"), or ''.
 */
export function placeIn (text) {
  for (const sentence of sentencesOf(text)) {
    const ask = FILE_WORK.exec(sentence)
    const path = ask && !CODE_ASK.test(ask[1]) ? placeOf(sentence) : ''
    if (path) return path
  }
  return ''
}

/** The folder a message names: a written path, or one named in words. */
export function namedFolder (text) {
  return folderIn(text) || placeIn(text)
}

// An ask to keep something in a file on this computer: "save this as
// index.html", "please save file in sites folder on desktop", "write it to
// a file".
const SAVE = new RegExp(LEAD + String.raw`(save|store|export|put|write|copy|move|create|make)\b(.*)`, 'is')
const SAVE_WHAT = /^\s*(?:it|this|that|them|these|those|everything|all|the|a|an|file|files|my|as|to|in|into|on|onto)\b/i
const STORE = String.raw`\s+(?:(?:a|an|the|my|this|that|one)\s+)?(?:new\s+)?(?:files?|folders?|disk|drive|computer|mac|pc|laptop|desktop|documents|downloads)${ENDS}`
const DESTINATION = new RegExp(String.raw`\b(?:to|into|in|onto|as)${STORE}|[\w-]+\.(?:${FILE_EXT})\b|(?:^|\s)~?[/\\]`, 'i')
// "on" a place, for what is there already: "write it on my desktop", not
// "write a poem on my laptop".
const ON_STORE = new RegExp(String.raw`\bon${STORE}`, 'i')
const NEW_THING = /^\s*(?:a|an|some|\d+)\s/i
const NEW_FILE = /^\s*(?:a|an|the)\s+(?:new\s+)?(?:file|folder)\b/i

/** Whether a message asks AI Chat to save something in a file here. */
export function savesFile (text) {
  return sentencesOf(text).some((sentence) => {
    const m = SAVE.exec(sentence)
    if (!m) return false
    const verb = m[1].toLowerCase()
    if (CODE_ASK.test(m[2])) return false
    if (verb === 'save' || verb === 'store' || verb === 'export') return SAVE_WHAT.test(m[2])
    return DESTINATION.test(m[2]) || (!NEW_THING.test(m[2]) && ON_STORE.test(m[2])) || ((verb === 'create' || verb === 'make') && NEW_FILE.test(m[2]))
  })
}

/** How to save files from a chat, for a save ask in a chat with no folder. */
export const SAVE_HOW = 'To save files, give this chat a folder: choose it with the folder button by the message box, or name it, as in "save it in the sites folder on my Desktop". PeerSky asks you first, and again before each file it makes or changes.'

/**
 * AI Chat's own answer to a save ask in a chat with no folder, where a
 * model said it could not reach the computer's files: why the folder named
 * could not be used, when one was, and how to give the chat one.
 * @param {{ builtin?: boolean, why?: string, path?: string }} o
 */
export function saveAnswer ({ builtin = true, why = '', path = '' } = {}) {
  if (!builtin) return folderProblem('not-builtin')
  const said = folderProblem(why, path)
  return said ? `${said} ${SAVE_HOW}` : SAVE_HOW
}

/** Why a folder could not be used, in AI Chat's words, or '' for nothing to say. */
export function folderProblem (why, path = '') {
  switch (why) {
    case 'missing': return `There is no folder at ${short(path, 80)}.`
    case 'disk': return 'AI Chat works in a folder, not a whole disk. Name a folder on it.'
    case 'home': return 'AI Chat works in a folder inside your home folder, not all of it. Name one in it.'
    case 'closed': return 'AI Chat does not work in system folders, hidden folders or PeerSky\'s own data.'
    case 'denied': return 'AI Chat was not allowed in that folder.'
    case 'not-builtin': return 'Folders work on PeerSky\'s built-in engine. Choose it in Settings > AI / LLMs.'
    case 'busy': return 'PeerSky is asking about a folder already.'
    case 'gesture': return 'Choose the folder with the folder button.'
    default: return ''
  }
}
