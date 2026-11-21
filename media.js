// Pictures and audio AI Chat made, kept with the chat on this computer only:
// in the page's own database (IndexedDB), never in LLM memory or anywhere
// that leaves it. A chat keeps a short record of each ({ id, kind, ... });
// the bytes stay here. The newest MAX_ITEMS, and at most MAX_BYTES of them,
// are kept; older ones go first. An incognito chat keeps none.

export const DB_NAME = 'ai-chat-media'
const STORE = 'media'
export const MAX_ITEMS = 120
export const MAX_BYTES = 300 * 1024 * 1024
// One picture or audio file, at most.
export const MAX_ITEM_BYTES = 40 * 1024 * 1024

// 'map': the tiles of a map shown above an answer, as PeerSky gave them.
const KINDS = new Set(['image', 'audio', 'map'])
const TYPES = { image: /^image\/(png|jpeg|webp)$/, audio: /^audio\/wav$/, map: /^application\/json$/ }

let opening = null

function open (indexedDB = globalThis.indexedDB) {
  if (!indexedDB) return Promise.reject(new Error('No database here'))
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore(STORE, { keyPath: 'id' })
        store.createIndex('at', 'at')
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    opening.catch(() => { opening = null })
  }
  return opening
}

function done (tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error || new Error('Stopped'))
  })
}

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
export async function putMedia (record, bytes, type) {
  const rec = cleanMedia(record)
  if (!rec || !TYPES[rec.kind].test(type) || !bytes?.byteLength || bytes.byteLength > MAX_ITEM_BYTES) return false
  const db = await open()
  const tx = db.transaction(STORE, 'readwrite')
  tx.objectStore(STORE).put({ ...rec, type, at: Date.now(), size: bytes.byteLength, blob: new Blob([bytes], { type }) })
  await done(tx)
  prune().catch(() => {})
  return true
}

/** A picture or audio file as { blob, type, ... }, or null when it is gone. */
export async function getMedia (id) {
  if (typeof id !== 'string') return null
  try {
    const db = await open()
    return (await request(db.transaction(STORE).objectStore(STORE).get(id))) || null
  } catch {
    return null
  }
}

export async function deleteMedia (ids) {
  const db = await open()
  const tx = db.transaction(STORE, 'readwrite')
  for (const id of ids) tx.objectStore(STORE).delete(id)
  await done(tx)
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

async function prune () {
  const db = await open()
  const items = []
  await new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).openCursor()
    req.onsuccess = () => {
      const cursor = req.result
      if (!cursor) return resolve()
      items.push({ id: cursor.value.id, at: cursor.value.at, size: cursor.value.size })
      cursor.continue()
    }
    req.onerror = () => reject(req.error)
  })
  const drop = overLimit(items)
  if (drop.length) await deleteMedia(drop)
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
