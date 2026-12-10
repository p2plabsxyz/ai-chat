// The one line an answer shows while it works: what it does right now, from
// each step of its way (llm-chat.js runInference), never a guess on a timer.
// In the words PeerSky on the phone uses too (app/ai/ai-chat.mjs), so both
// read the same. A wait on a device (route.js waitText) and the web search
// (web.js stepText) come first; these are the answer's own steps.

// The most of the person's own words a line shows.
const STATUS_CHARS = 24
// And of a file's name, which keeps its end.
const FILE_CHARS = 28
// Quote marks of its own: the line puts the words in quotes.
const QUOTES = /["“”„«»「」『』]/g

// Not control characters, nor the ones that hide or turn text around.
function shown (character) {
  const code = character.codePointAt(0)
  return !(code < 0x20 || (code >= 0x7f && code <= 0x9f) || (code >= 0x200b && code <= 0x200f) || (code >= 0x202a && code <= 0x202e) || (code >= 0x2060 && code <= 0x2069) || code === 0xfeff)
}

function plain (text, max) {
  return Array.from(String(text ?? '').slice(0, max * 4)).map((c) => (shown(c) ? c : ' ')).join('').replace(/\s+/g, ' ').trim()
}

/**
 * A short piece of what the person typed or said, for a status line: its
 * first line or sentence, cut at a word to at most max characters, with "…"
 * where it was cut. Nothing but those words: never a file, a page or memory.
 */
export function statusWords (text, max = STATUS_CHARS) {
  const first = String(text ?? '').slice(0, 2000).split('\n').find((line) => line.trim()) || ''
  let value = plain(first, 400).replace(QUOTES, '').replace(/\s+/g, ' ').trim()
  const end = value.search(/[.!?;。！？](?:\s|$)/u)
  if (end > 0) value = value.slice(0, end)
  value = value.replace(/^[\s'‘’,:-]+|[\s'‘’,:-]+$/g, '')
  const characters = Array.from(value)
  if (characters.length <= max) return value
  // Cut where a word ends: at max when the next character starts no word.
  const head = characters.slice(0, max).join('')
  const space = /[\s,;:)]/.test(characters[max]) ? head.length : head.lastIndexOf(' ')
  return (space > max / 2 ? head.slice(0, space) : head).replace(/[\s,;:-]+$/, '') + '…'
}

/** A file's name for a status line, keeping its end ("report…final.pdf"). */
export function fileLabel (name) {
  const value = Array.from(plain(name, 200))
  if (value.length <= FILE_CHARS) return value.join('')
  return value.slice(0, 16).join('') + '…' + value.slice(-11).join('')
}

/** The Thinking line: what it thinks about, in the person's own words. */
export function thinkingLine (topic) {
  const words = typeof topic === 'string' ? topic.trim() : ''
  return words ? `Thinking about “${words}”` : 'Thinking…'
}

// Once the words of an answer come: voice mode says so until it speaks.
export const WRITING = 'Writing the answer'

/**
 * What an answer is doing before its words come: { kind, topic, ... }, the
 * topic being statusWords of the question.
 *   devices: asking the person's other devices what they remember
 *   remember: reading memory for a question about the past (about: the
 *     words it is about, memory.js memoryAbout)
 *   pictures / files: the model reading what came with the question
 *   think: the model working on the question
 */
export function stepLine (step) {
  switch (step?.kind) {
    case 'devices':
      return 'Asking your other devices what they remember'
    case 'remember': {
      const about = (Array.isArray(step.about) ? step.about : []).map((w) => plain(w, 30).slice(0, 30)).filter(Boolean).slice(0, 2)
      return about.length ? `Remembering what you said about ${about.join(' and ')}` : 'Remembering what you said'
    }
    case 'pictures':
      return step.count > 1 ? `Looking at your ${step.count} pictures` : 'Looking at your picture'
    case 'files':
      return step.count > 1 || !step.name ? `Reading your ${Math.max(1, step.count || 0)} file${step.count > 1 ? 's' : ''}` : `Reading ${step.name}`
    default:
      return thinkingLine(step?.topic)
  }
}

/**
 * The step for a question and the files that go with it: pictures alone,
 * files (one by name), or thinking about the question.
 * @param {string} question
 * @param {Array<{ kind: string, name?: string }>} files
 */
export function stepFor (question, files = []) {
  const topic = statusWords(question)
  const list = Array.isArray(files) ? files : []
  if (!list.length) return { kind: 'think', topic }
  const pictures = list.filter((f) => f?.kind === 'image').length
  if (pictures === list.length) return { kind: 'pictures', topic, count: pictures }
  return { kind: 'files', topic, count: list.length, name: list.length === 1 ? fileLabel(list[0]?.name) : '' }
}
