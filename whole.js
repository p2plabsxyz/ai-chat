// A long file asked about as a whole ("critique this paper", "summarize
// it"): what does not fit what the model reads at once is read in parts,
// the model writing notes on each, and the answer comes from the notes.
// Sent in part alone (attachments.js pickPassages), a ten-page paper went at
// a quarter of its text, and the model asked the person to share the
// sections it never got. A question about one part ("what is in Table 2?")
// keeps the quick way, the passages that match it.
//
// Each part goes as the answer does, to the model picked, on the person's
// own devices only. The notes stay with the file in the tab, so a later
// question about the whole of it is answered from them at once.
//
// No DOM here, so tests run it as it is (test/llm/ai-chat-whole.test.js).

import { budgetFor, cleanName, fileBlock, passagesOf, planFiles, textTokens } from './attachments.js'
import { fileLabel } from './status.js'

export const WHOLE_READ = Object.freeze({
  // Parts read for one file at most. At 8,192 tokens that is about
  // 300,000 tokens of text, more than a file in the message box holds.
  parts: 48,
  // Tokens of notes on one part: the notes of all parts share half of what
  // the answer reads, within these.
  minNote: 120,
  maxNote: 600,
  // Characters of one part's notes kept, whatever a server sends, and of
  // the question that goes with each part.
  noteChars: 8000,
  questionChars: 400,
  temperature: 0.3
})

const RULES = 'You read one part of a long file and write notes on it, so that a question about the whole file can be answered from the notes on every part. Write plain notes on this part only: each section in it by its number and name as the file gives them, what it says, its claims, methods, numbers and results, how it compares with other work, and anything that bears on the question. Keep names and numbers exact. Notes only: no greeting, no answer to the question yet, no questions.'

// Asks about all of a file: a summary, a review, its main points.
const WHOLE = new RegExp([
  String.raw`\bsumm(?:ary|aries|ari[sz](?:e|es|ed|ing))\b`,
  String.raw`\btl;?\s?dr\b`,
  String.raw`\b(?:overview|gist|outline|critique|criticism|criticize|criticise|review|feedback|assess|evaluate|evaluation|analy[sz]e|analysis|proofread|takeaways?)\b`,
  String.raw`\b(?:strengths?|weaknesses?|limitations|pros and cons)\b`,
  String.raw`\b(?:main|key|important|central) (?:points?|ideas?|findings?|arguments?|claims?|contributions?|results?|messages?|themes?)\b`,
  String.raw`\b(?:go|went) (?:through|over)\b`,
  String.raw`\bbreak (?:it |this |that )?down\b`,
  String.raw`\b(?:thoughts (?:on|about)|what do you think|your (?:opinion|take|view|thoughts))\b`,
  String.raw`\bwhat(?:'s|’s| is| does)\s+(?:it|this|that|(?:this|that|the|my|your) \w+)\s+(?:about|say|argue|cover|propose|claim|show)\b`,
  String.raw`\bexplain (?:it|this|that|(?:this|that|the|my) (?:paper|file|document|pdf|book|report|article|essay|text|thesis|draft|story|code))\b`,
  String.raw`\b(?:whole|entire|all of (?:it|this|the))\b`
].join('|'), 'i')
// A question about one part of it, which the passages that match it answer.
const ONE_PART = /\b(?:section|chapter|table|figure|fig\.|page|appendix|equation|eq\.|algorithm|theorem|lemma|listing|line|paragraph|slide|sheet)\s*[\dIVX]/i
const NAMED_PART = /\bthe (?:abstract|introduction|intro|conclusions?|references|bibliography|acknowledge?ments|related work)\b/i

/** Whether a question asks about a file as a whole, not about one part of it. */
export function asksWhole (question) {
  const text = String(question ?? '').slice(0, 2000)
  return WHOLE.test(text) && !ONE_PART.test(text) && !NAMED_PART.test(text)
}

/**
 * The text files of a question that do not fit `budget` (attachments.js
 * budgetFor) whole: those planFiles would send in part or not at all.
 * @param {object[]} items Files as files.js reads them.
 */
export function tooLong (items, budget) {
  const texts = (Array.isArray(items) ? items : []).filter((i) => i && i.kind !== 'image' && typeof i.text === 'string' && i.text.trim())
  if (!texts.length) return []
  // planFiles gives a file that fits as it is, and a copy of one it cuts.
  const { take } = planFiles(texts, budget)
  return texts.filter((item) => !take.includes(item))
}

/**
 * A long text in parts of about `tokens` each at most, in reading order and
 * near the same size: { text, from, to }, from and to its first and last
 * page (0 for a text with no pages). A part says where each page starts,
 * as the file's own text does ([Page N]).
 */
export function partsOf (text, tokens) {
  const all = passagesOf(text)
  const cost = all.map((p) => textTokens(p.text) + 4)
  const total = cost.reduce((a, b) => a + b, 0)
  const room = Math.max(64, Math.floor(tokens) || 0)
  const even = total / Math.max(1, Math.ceil(total / room))
  const parts = []
  let part = null
  all.forEach((passage, i) => {
    if (part && (part.tokens + cost[i] > room || part.tokens >= even)) {
      parts.push(part)
      part = null
    }
    part ||= { lines: [], tokens: 0, from: passage.page, to: passage.page, page: 0 }
    if (passage.page && passage.page !== part.page) {
      part.lines.push(`[Page ${passage.page}]`)
      part.page = passage.page
    }
    part.lines.push(passage.text)
    part.tokens += cost[i]
    part.from ||= passage.page
    part.to = passage.page
  })
  if (part) parts.push(part)
  return parts.map(({ lines, from, to }) => ({ text: lines.join('\n'), from, to }))
}

/** Where a part is: "pages 3 to 5 of 10", "page 4 of 10", or "part 2 of 4". */
export function partWords (part, { pages = 0, index = 0, count = 1 } = {}) {
  const from = part?.from || (part?.to ? 1 : 0)
  const to = part?.to || 0
  if (pages > 1 && from > 0) return from === to ? `page ${from} of ${pages}` : `pages ${from} to ${to} of ${pages}`
  return `part ${index + 1} of ${count}`
}

/** The step line while a part is read: "Reading pages 3 to 5 of 10". */
export function readingLine (part, { name = '', ...where } = {}) {
  const words = partWords(part, where)
  return name ? `Reading ${fileLabel(name)}, ${words}` : `Reading ${words}`
}

/** What the model is asked for one part's notes. */
export function notesRequest ({ name, part, question, words, ...where }) {
  return [
    { role: 'system', content: `${RULES} At most ${words} words.` },
    { role: 'user', content: `${fileBlock(`${cleanName(name)}, ${partWords(part, where)}`, part.text)}\n\nThe question about the whole file: ${String(question ?? '').slice(0, WHOLE_READ.questionChars)}` }
  ]
}

/**
 * What stands for the file in the answer's request: the notes on every
 * part, each under where it is in the file.
 */
export function notesText ({ parts, notes, pages = 0, count = parts.length }) {
  const lines = [`Your notes on all of this file, read in ${count} parts, in order. The question is about the whole file: answer from the notes on every part, as one who read all of it, without speaking of notes or parts. The person attached the whole file: never ask them to share or paste any of it.`]
  parts.forEach((part, index) => {
    const where = partWords(part, { pages, index, count })
    lines.push('', `[${where[0].toUpperCase()}${where.slice(1)}]`, String(notes[index] || '').trim() || '(No notes.)')
  })
  if (count > parts.length) {
    const last = parts.at(-1)
    lines.push('', last?.to && pages ? `Pages ${last.to} to ${pages} were not read: the file is longer than AI Chat reads in parts.` : `Parts ${parts.length + 1} to ${count} were not read: the file is longer than AI Chat reads in parts.`)
  }
  return lines.join('\n')
}

/**
 * A file as the answer's request takes it: its notes in place of its text,
 * once it was read in parts, for a question about all of it.
 */
export function withNotes (item) {
  return typeof item?.notes?.text === 'string' && item.notes.text ? { ...item, text: item.notes.text, cut: false } : item
}

function stopped () {
  return new Error('Stopped')
}

// What a promise gives, or Stopped as soon as the signal says so.
function unlessStopped (promise, signal) {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(stopped())
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(stopped())
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

// The words of one answer, its reasoning left out.
async function wordsOf (open, args, signal) {
  const opening = Promise.resolve(open(args))
  // Stopped while it opened: closed as soon as it is open, never left to run.
  const stream = await unlessStopped(opening, signal).catch((error) => {
    opening.then((late) => late?.close(), () => {})
    throw error
  })
  let text = ''
  try {
    for (;;) {
      const step = await unlessStopped(stream.next(), signal)
      if (!step || step.done) break
      const chunk = typeof step.value === 'string' ? { content: step.value } : (step.value || {})
      if (typeof chunk.content === 'string') text += chunk.content
      if (text.length > WHOLE_READ.noteChars * 2) break
    }
  } finally {
    stream.close()
  }
  return text.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '').trim().slice(0, WHOLE_READ.noteChars)
}

/**
 * Reads each file in parts with the model, and keeps the notes with the
 * file (file.notes) for the answer and for later questions about it while
 * the tab is open. A part read before, as when the answer started over
 * with another message, is not read again.
 * @param {object[]} files Text files, as tooLong gives them.
 * @param {object} o
 * @param {string} o.question
 * @param {number} [o.contextTokens] What the model reads at once.
 * @param {(args: object) => Promise<{ next: Function, close: Function }>} o.open
 *   Opens a chat stream, as the answer's own: { messages, maxTokens,
 *   temperature, private, docs }.
 * @param {(line: string) => void} [o.onStep] The step line for each part.
 * @param {AbortSignal} [o.signal] Stop: the part being read ends at once.
 */
export async function readInParts (files, { question = '', contextTokens, open, onStep = () => {}, signal } = {}) {
  const context = Number.isInteger(contextTokens) && contextTokens >= 512 ? contextTokens : 8192
  // A part, the rules and the question, with room for the part's notes.
  // The same for every question, so notes made for one serve the next.
  const room = Math.floor((context - WHOLE_READ.maxNote) * 0.9) - textTokens(RULES) - Math.ceil(WHOLE_READ.questionChars / 2) - 64
  // The notes of all parts take half of what the answer reads at most.
  const notesRoom = Math.floor(budgetFor({ contextTokens: context }).tokens / 2)
  for (const file of files) {
    const all = partsOf(file.text, room)
    const parts = all.slice(0, WHOLE_READ.parts)
    const key = `${room}:${all.length}`
    if (file.notes?.key !== key) file.notes = { key, read: [], text: '' }
    if (file.notes.text) continue
    const pages = all.reduce((n, p) => Math.max(n, p.to), 0)
    const tokens = Math.min(WHOLE_READ.maxNote, Math.max(WHOLE_READ.minNote, Math.floor(notesRoom / parts.length)))
    const where = (index) => ({ pages, index, count: all.length })
    for (const [index, part] of parts.entries()) {
      if (typeof file.notes.read[index] === 'string') continue
      if (signal?.aborted) throw stopped()
      onStep(readingLine(part, { name: files.length > 1 ? file.name : '', ...where(index) }))
      const messages = notesRequest({ name: file.name, part, question, words: Math.round(tokens * 0.7), ...where(index) })
      // The file's text stays on the person's own devices, as the answer's
      // does, and PeerSky's docs do not go with it.
      file.notes.read[index] = await wordsOf(open, { messages, maxTokens: tokens, temperature: WHOLE_READ.temperature, private: true, docs: false }, signal)
    }
    file.notes.text = notesText({ parts, notes: file.notes.read, pages, count: all.length })
  }
}
