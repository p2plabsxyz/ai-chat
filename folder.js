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
