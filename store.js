// AI Chat's chats as PeerSky keeps them (window.aiChatStore): every message,
// the draft in each chat's message box, the names given to chats and the
// pinned ones, on this computer, locked with the system's safe storage.
// Never in this page's own storage (localStorage, IndexedDB), which is plain
// files on disk. Pictures, audio and maps go the same way (media.js).
//
// What was read stays here too, so drafts, names and pins are there at once
// while the page draws; each change goes to PeerSky as it is made. Without
// window.aiChatStore nothing is kept, and an incognito window gets nothing
// kept. No DOM here, so tests run it as it is (test/llm/ai-chat-store.test.js).

import { withThumbsWithin } from './attachments.js'

const EMPTY = () => ({ current: null, titles: {}, pinned: [], drafts: {} })

function clean (state) {
  const out = EMPTY()
  if (!state || typeof state !== 'object') return out
  if (typeof state.current === 'string') out.current = state.current
  if (state.titles && typeof state.titles === 'object') {
    for (const [id, title] of Object.entries(state.titles)) if (typeof title === 'string') out.titles[id] = title
  }
  if (Array.isArray(state.pinned)) out.pinned = state.pinned.filter((id) => typeof id === 'string')
  if (state.drafts && typeof state.drafts === 'object') {
    for (const [id, text] of Object.entries(state.drafts)) if (typeof text === 'string') out.drafts[id] = text
  }
  return out
}

export function createStore (api = null) {
  let state = EMPTY()
  // Chats read or saved since the page opened: id -> messages.
  const chats = new Map()
  // Chats deleted since: nothing more is kept for them, a draft left in the
  // box as the chat goes included.
  const gone = new Set()
  // Settled once the first open() has read what is kept, for a part of the
  // page that needs the drafts and did not ask for them (agents-ui.js).
  let wasOpened
  const opened = new Promise((resolve) => { wasOpened = resolve })
  const call = (name, ...args) => {
    if (!api || typeof api[name] !== 'function') return Promise.resolve(null)
    try {
      return Promise.resolve(api[name](...args)).catch(() => null)
    } catch {
      return Promise.resolve(null)
    }
  }

  return {
    /** Reads what is kept: the chat shown last, drafts, names and pins. */
    async open () {
      const got = await call('open')
      // Not asked, or no answer: what was read before stays.
      if (got) {
        state = clean(got)
        // Read again when asked: a chat may have gone meanwhile (Clear memory).
        chats.clear()
      }
      wasOpened()
      return state
    },

    /** Settles once what is kept was first read. */
    get opened () {
      return opened
    },

    /** The chat shown last, or null. */
    get current () {
      return state.current
    },

    setCurrent (id) {
      if (state.current === id) return
      state.current = id
      call('update', { current: id })
    },

    titles () {
      return { ...state.titles }
    },

    setTitle (id, title) {
      if (gone.has(id)) return
      if (title) state.titles[id] = title
      else delete state.titles[id]
      call('update', { title: [id, title || null] })
    },

    pinned () {
      return new Set(state.pinned)
    },

    setPinned (ids) {
      state.pinned = [...ids]
      call('update', { pinned: state.pinned })
    },

    draft (id) {
      return state.drafts[id] || ''
    },

    setDraft (id, text) {
      if (gone.has(id)) return
      const value = text || ''
      if ((state.drafts[id] || '') === value) return
      if (value) state.drafts[id] = value
      else delete state.drafts[id]
      call('update', { draft: [id, value || null] })
    },

    /** A chat's draft goes to another chat, and nothing stays under the first. */
    moveDraft (from, to) {
      const text = this.draft(from)
      if (!text || from === to) return
      this.setDraft(to, text)
      this.setDraft(from, '')
    },

    /** A chat's messages as they were last saved here or read, or null. */
    cached (id) {
      return chats.has(id) ? chats.get(id) : null
    },

    /** A chat's messages, [] when none are kept. */
    async chat (id) {
      if (chats.has(id)) return chats.get(id)
      const messages = await call('chat', id)
      if (!Array.isArray(messages)) return []
      // Saved here while it was being read: that is newer.
      if (!chats.has(id)) chats.set(id, messages)
      return chats.get(id)
    },

    /** Saves a chat's messages, its pictures' small copies within their room. */
    saveChat (id, messages) {
      if (gone.has(id)) return Promise.resolve(null)
      const kept = withThumbsWithin(messages)
      chats.set(id, kept)
      return call('save', id, kept)
    },

    /** A chat with its draft, name, pin and pictures. */
    deleteChat (id) {
      gone.add(id)
      chats.delete(id)
      delete state.drafts[id]
      delete state.titles[id]
      state.pinned = state.pinned.filter((p) => p !== id)
      if (state.current === id) state.current = null
      return call('remove', id)
    },

    putMedia (args) {
      return call('putMedia', args)
    },

    getMedia (id) {
      return call('getMedia', id)
    }
  }
}

export const store = createStore(globalThis.window?.aiChatStore || null)
