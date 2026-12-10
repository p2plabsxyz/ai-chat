// Just enough of ZIP to read the text in an Office file. Entries are read one
// at a time, unpacked with the browser's own DecompressionStream, and every
// size is checked as the bytes come, not as the file claims: a small file
// that unpacks into gigabytes stops at the limit.

export const MAX_ENTRIES = 20000
// What one entry, and all entries read together, may unpack to.
export const MAX_ENTRY_BYTES = 32 * 1024 * 1024
export const MAX_TOTAL_BYTES = 96 * 1024 * 1024

export class ZipError extends Error {
  constructor (message, code = 'ERR_ZIP') {
    super(message)
    this.name = 'ZipError'
    this.code = code
  }
}

function u16 (b, at) {
  return b[at] | (b[at + 1] << 8)
}

function u32 (b, at) {
  return (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16)) + b[at + 3] * 0x1000000
}

// The end of the central directory: in the last 64 KB, before any comment.
function findEnd (bytes) {
  const stop = Math.max(0, bytes.length - 22 - 0xffff)
  for (let i = bytes.length - 22; i >= stop; i--) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) return i
  }
  return -1
}

/**
 * The entries of a ZIP file, without unpacking any.
 * @param {Uint8Array} bytes
 * @returns {{ names: string[], read: (name: string) => Promise<Uint8Array|null> }}
 */
export function openZip (bytes) {
  if (!(bytes instanceof Uint8Array)) throw new ZipError('Not a ZIP file')
  const end = findEnd(bytes)
  if (end < 0) throw new ZipError('Not a ZIP file')
  const count = u16(bytes, end + 10)
  const size = u32(bytes, end + 12)
  const offset = u32(bytes, end + 16)
  // ZIP64 keeps its sizes elsewhere; Office files never need it.
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) throw new ZipError('ZIP64 is not read', 'ERR_ZIP64')
  if (count > MAX_ENTRIES) throw new ZipError('Too many entries')
  if (offset + size > end) throw new ZipError('Broken ZIP file')

  const entries = new Map()
  const utf8 = new TextDecoder('utf-8')
  const latin1 = new TextDecoder('latin1')
  let at = offset
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || u32(bytes, at) !== 0x02014b50) throw new ZipError('Broken ZIP file')
    const flags = u16(bytes, at + 8)
    const method = u16(bytes, at + 10)
    const packed = u32(bytes, at + 20)
    const unpacked = u32(bytes, at + 24)
    const nameLength = u16(bytes, at + 28)
    const extraLength = u16(bytes, at + 30)
    const commentLength = u16(bytes, at + 32)
    const local = u32(bytes, at + 42)
    const nameBytes = bytes.subarray(at + 46, at + 46 + nameLength)
    const name = (flags & 0x800 ? utf8 : latin1).decode(nameBytes)
    // The first entry of a name wins, the way Office reads them.
    if (!entries.has(name)) entries.set(name, { flags, method, packed, unpacked, local })
    at += 46 + nameLength + extraLength + commentLength
  }

  let total = 0
  return {
    names: [...entries.keys()],
    // An entry's bytes, or null when there is no such entry.
    async read (name) {
      const entry = entries.get(name)
      if (!entry) return null
      if (entry.flags & 0x1) throw new ZipError('The file is locked with a password', 'ERR_ZIP_LOCKED')
      if (entry.unpacked > MAX_ENTRY_BYTES) throw new ZipError('An entry is too large', 'ERR_ZIP_SIZE')
      const at = entry.local
      if (at + 30 > bytes.length || u32(bytes, at) !== 0x04034b50) throw new ZipError('Broken ZIP file')
      const start = at + 30 + u16(bytes, at + 26) + u16(bytes, at + 28)
      if (start + entry.packed > bytes.length) throw new ZipError('Broken ZIP file')
      const data = bytes.subarray(start, start + entry.packed)
      const limit = Math.min(MAX_ENTRY_BYTES, MAX_TOTAL_BYTES - total)
      let out
      if (entry.method === 0) {
        if (data.length > limit) throw new ZipError('An entry is too large', 'ERR_ZIP_SIZE')
        out = data
      } else if (entry.method === 8) {
        out = await inflate(data, limit)
      } else {
        throw new ZipError('Unknown compression', 'ERR_ZIP_METHOD')
      }
      total += out.length
      return out
    }
  }
}

// Unpacks raw deflate data, and stops as soon as it passes `limit` bytes.
async function inflate (data, limit) {
  if (typeof DecompressionStream !== 'function') throw new ZipError('This browser cannot unpack ZIP files', 'ERR_ZIP_METHOD')
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const reader = stream.getReader()
  const chunks = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > limit) throw new ZipError('An entry is too large', 'ERR_ZIP_SIZE')
      chunks.push(value)
    }
  } catch (err) {
    reader.cancel().catch(() => {})
    if (err instanceof ZipError) throw err
    throw new ZipError('Broken ZIP file')
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}
