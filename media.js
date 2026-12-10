// Pictures and audio AI Chat made, and the maps it showed, kept with the chat
// on this computer only: by PeerSky, locked with the system's safe storage
// with the chats (store.js), never in LLM memory or anywhere that leaves it.
// A chat keeps a short record of each ({ id, kind, ... }); the bytes are kept
// apart. The newest MAX_ITEMS, and at most MAX_BYTES of them, are kept; older
// ones go first. An incognito chat keeps none.
//
// 'sent': a copy of a picture sent with a question, at the size models read
// (attachments.js KEPT_SIDE), so a follow-up sends it again after the chat
// is opened again. They have room of their own (SENT_LIMITS), so they never
// push out what AI Chat made.
//
// Before, they were in this page's own database (IndexedDB), which is plain
// files on disk: moveOldMedia hands them to PeerSky and deletes it, so that
// nothing of them stays in those files.

import { store } from './store.js'

export const DB_NAME = 'ai-chat-media'
const STORE = 'media'
export const MAX_ITEMS = 120
export const MAX_BYTES = 300 * 1024 * 1024
// One picture or audio file, at most.
export const MAX_ITEM_BYTES = 40 * 1024 * 1024

// One question sends at most a few again (attachments.js EARLIER_PICTURES),
// so these cover many chats; a copy is about 100 to 300 KB.
export const SENT_LIMITS = Object.freeze({ maxItems: 200, maxBytes: 64 * 1024 * 1024 })

// 'map': the tiles of a map shown above an answer, as PeerSky gave them.
const KINDS = new Set(['image', 'audio', 'map', 'sent'])
export const TYPES = Object.freeze({ image: /^image\/(png|jpeg|webp)$/, audio: /^audio\/wav$/, map: /^application\/json$/, sent: /^image\/jpeg$/ })

function request (req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/** A new id for a picture or audio file. */
export function mediaId () {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
}

/**
 * A record of a picture or audio file as a chat keeps it, or null: what is
 * shown with it, nothing else.
 */
export function cleanMedia (value) {
  if (!value || typeof value !== 'object') return null
  if (typeof value.id !== 'string' || !/^[a-z0-9-]{4,40}$/.test(value.id) || !KINDS.has(value.kind)) return null
  const out = { id: value.id, kind: value.kind }
  if (typeof value.model === 'string') out.model = value.model.slice(0, 120)
  if (typeof value.prompt === 'string') out.prompt = value.prompt.slice(0, 500)
  for (const key of ['ms', 'width', 'height', 'seconds']) {
    if (Number.isFinite(value[key]) && value[key] >= 0 && value[key] < 1e9) out[key] = value[key]
  }
  return out
}

/** Keeps the bytes of a picture or audio file with its record. */
export async function putMedia (record, bytes, type, { keep = store } = {}) {
  const rec = cleanMedia(record)
  if (!rec || !TYPES[rec.kind].test(type) || !bytes?.byteLength || bytes.byteLength > MAX_ITEM_BYTES) return false
  const result = await keep.putMedia({ record: rec, type, bytes: new Uint8Array(bytes) })
  return result?.ok === true
}

/** A picture or audio file as { blob, type, ... }, or null when it is gone. */
export async function getMedia (id, { keep = store } = {}) {
  if (typeof id !== 'string') return null
  const got = await keep.getMedia(id)
  if (!got?.record || typeof got.type !== 'string' || !got.bytes) return null
  return { ...got.record, type: got.type, blob: new Blob([got.bytes], { type: got.type }) }
}

/**
 * Pictures and audio kept in this page's own database before, handed to
 * PeerSky with their records and times, then the database deleted, a few
 * seconds later and without waiting for it (deleteWithoutTrace). Kept as it
 * is while PeerSky does not take one it should (AI off, say), to try again
 * next time. Returns how many moved.
 */
export async function moveOldMedia ({ indexedDB = globalThis.indexedDB, keep = store, settle = TIDY_SETTLE, wait = false } = {}) {
  if (!indexedDB?.databases) return 0
  let names
  try {
    names = (await indexedDB.databases()).map((d) => d.name)
  } catch {
    return 0
  }
  if (!names.includes(DB_NAME)) return 0
  const db = await new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME)
    // Not there after all: nothing to make.
    req.onupgradeneeded = () => req.transaction.abort()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
  })
  if (!db) return 0
  let moved = 0
  let left = 0
  try {
    const items = db.objectStoreNames.contains(STORE) ? await request(db.transaction(STORE).objectStore(STORE).getAll()) : []
    for (const item of items) {
      const rec = cleanMedia(item)
      if (!rec || !(item.blob instanceof Blob) || !TYPES[rec.kind].test(item.type)) continue
      const bytes = new Uint8Array(await item.blob.arrayBuffer())
      const result = await keep.putMedia({ record: rec, type: item.type, bytes, at: item.at })
      if (result?.ok === true) moved++
      else left++
    }
  } catch {
    left++
  } finally {
    db.close()
  }
  if (!left) {
    const tidy = deleteWithoutTrace(indexedDB, settle)
    if (wait) await tidy
    else tidy.catch(() => {})
  }
  return moved
}

// A database made only to be deleted, for deleteWithoutTrace: what is
// written to it (more than LevelDB keeps in memory, 4 MB in Chromium, in
// pieces well under the size IndexedDB keeps in a file of its own), and how
// long Chromium is given after it is deleted.
export const TIDY_NAME = 'ai-chat-tidy'
const TIDY_BYTES = 8 * 1024 * 1024
const TIDY_PIECE = 48 * 1024
const TIDY_SETTLE = 2000

function deleteDatabase (indexedDB, name) {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name)
    req.onsuccess = req.onerror = req.onblocked = () => resolve()
  })
}

// IndexedDB keeps its records in LevelDB, which keeps a deleted record in its
// files until it writes them again, and Chromium does that only when it
// picks. Deleting a database is one time it does, for the files that hold
// that database, but only for what is already in a file. So first more
// than LevelDB keeps in memory is written to a database made for it, which
// has LevelDB write all it holds in memory to a file, the old records with
// it, and then the old database is deleted, which writes that file again
// without them. A page closed in between does it all again the next time.
async function deleteWithoutTrace (indexedDB, settle) {
  const tidy = await new Promise((resolve) => {
    const req = indexedDB.open(TIDY_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
  })
  if (tidy) {
    const piece = 'x'.repeat(TIDY_PIECE)
    try {
      for (let at = 0; at * TIDY_PIECE < TIDY_BYTES; at += 16) {
        const tx = tidy.transaction(STORE, 'readwrite')
        for (let i = at; i < at + 16; i++) tx.objectStore(STORE).put(piece, i)
        await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error) })
      }
    } catch {}
    tidy.close()
    await deleteDatabase(indexedDB, TIDY_NAME)
  }
  if (settle > 0) await new Promise((resolve) => setTimeout(resolve, settle))
  await deleteDatabase(indexedDB, DB_NAME)
}

/**
 * Which of `items` ({ id, at, size }) to let go so that at most maxItems
 * and maxBytes stay, the newest kept.
 */
export function overLimit (items, { maxItems = MAX_ITEMS, maxBytes = MAX_BYTES } = {}) {
  const newest = [...items].sort((a, b) => b.at - a.at)
  const drop = []
  let bytes = 0
  newest.forEach((item, i) => {
    bytes += item.size || 0
    if (i >= maxItems || bytes > maxBytes) drop.push(item.id)
  })
  return drop
}

// "1.6 s", "12 s", "1 min 5 s"
export function seconds (ms) {
  const s = ms / 1000
  if (s < 10) return `${s.toFixed(1)} s`
  if (s < 60) return `${Math.round(s)} s`
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`
}

/** The line under a picture: the model and how long it took. */
export function pictureCaption (rec) {
  return [rec.model, Number.isFinite(rec.ms) ? seconds(rec.ms) : ''].filter(Boolean).join(' · ')
}

/** A file name for saving: the words it was made from, made safe. */
export function fileName (rec, ext) {
  const words = String(rec.prompt || (rec.kind === 'image' ? 'picture' : 'audio'))
    .replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'file'
  return `${words}.${ext}`
}
