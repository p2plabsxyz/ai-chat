// Each chat keeps its own things while the person is in another one: the
// files waiting in its message box, its draft, the messages waiting for an
// answer, and while its answer is on its way, its messages as they are on
// the page. Switching chats puts one chat's things on the shelf and takes
// the other's down, so nothing of one chat shows in another, and an answer
// that finishes in the background lands in its own chat. No DOM here, so
// tests run it as it is (test/llm/ai-chat-chats.test.js).

/**
 * Where an empty new chat's files and draft wait when the person goes to
 * another chat: the next new chat gets them back. Never a chat's id.
 */
export const NEW_CHAT = 'new-chat'

/** Where a chat's draft is kept on this computer. */
export function draftKey (sessionId) {
  return `ai-chat-draft-${sessionId}`
}

const EMPTY = () => ({ files: [], draft: '', els: null, queued: [] })

function isEmpty (entry) {
  return !entry.files.length && !entry.draft && !entry.els && !entry.queued.length
}

export class Shelf {
  constructor () {
    this.chats = new Map()
  }

  /** A chat's things, or null when it has none here. */
  peek (sessionId) {
    return this.chats.get(sessionId) || null
  }

  /**
   * Keeps some of a chat's things: { files, draft, els, queued }. Fields
   * not given stay as they were; an empty list or '' clears one.
   */
  keep (sessionId, part = {}) {
    const entry = { ...(this.chats.get(sessionId) || EMPTY()) }
    if (Array.isArray(part.files)) entry.files = part.files
    if (typeof part.draft === 'string') entry.draft = part.draft
    if ('els' in part) entry.els = Array.isArray(part.els) && part.els.length ? part.els : null
    if (Array.isArray(part.queued)) entry.queued = part.queued
    if (isEmpty(entry)) this.chats.delete(sessionId)
    else this.chats.set(sessionId, entry)
    return this.chats.get(sessionId) || null
  }

  /** A chat's things, taken off the shelf to show: { files, draft, els, queued }. */
  take (sessionId) {
    const entry = this.chats.get(sessionId) || EMPTY()
    this.chats.delete(sessionId)
    return entry
  }

  /** The files waiting in a chat that is not shown. */
  files (sessionId) {
    return this.chats.get(sessionId)?.files || []
  }

  drop (sessionId) {
    this.chats.delete(sessionId)
  }
}
