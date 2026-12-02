// Files attached to a question: what kind each one is, and which of them fit
// what the model reads at once. No DOM here, so tests run it as it is
// (test/llm/ai-chat-attachments.test.js). files.js reads the files.

// Any one file is read only up to this size, so a big one cannot fill memory.
export const MAX_FILE_BYTES = 64 * 1024 * 1024
// A picture this many pixels or more is not opened: a small file can still
// unpack into gigabytes.
export const MAX_PIXELS = 100 * 1000 * 1000
// Text kept of one file. A model reads far less at once; this only bounds
// what waits in the message box.
export const MAX_FILE_TEXT = 1000 * 1000
// What the message box holds at most, all files together. More could never
// go with one question.
export const MAX_HELD_TEXT = 4 * 1000 * 1000
export const MAX_HELD_PICTURE_BYTES = 64 * 1024 * 1024
// The AI mesh reads at most 256 parts of a message (lib/body.js), each text
// at most 1,000,000 characters. The question and every file's text go as
// one part, each picture as one more.
export const MAX_PARTS = 256
export const MAX_MESSAGE_TEXT = 960 * 1000
// A request to another device is 4 MB at most (lib/protocol.js MAX_RAW).
// PeerSky adds its docs and system message, so the page keeps room for them.
export const MAX_REMOTE_BYTES = 3.5 * 1024 * 1024
// On this computer the mesh takes 24 MB (lib/body.js MAX_TOTAL).
export const MAX_LOCAL_BYTES = 20 * 1024 * 1024
// Pictures go at most this many pixels on the longer side, and no smaller
// than the least a model still reads well, when many share the context.
export const PICTURE_SIDE = 1568
export const MIN_PICTURE_SIDE = 448
// A follow-up sends the pictures of earlier questions again, the newest
// this many. At 1024 pixels a photo takes 1,000 to 1,400 tokens, so four fit
// beside a short chat in the 8,192 most models here read at once, and
// pictureSide draws them smaller when there is less room. A follow-up is
// most often about the last picture or two.
export const EARLIER_PICTURES = 4
// The copy of a sent picture kept with the chat for that (media.js 'sent'):
// this many pixels on its longer side at most.
export const KEPT_SIDE = 1024
// A text file cut to fit keeps at least this many tokens, or is left out.
const MIN_CUT_TOKENS = 256

const IMAGE_EXT = new Set(['png', 'apng', 'jpg', 'jpeg', 'jpe', 'jfif', 'pjpeg', 'pjp', 'gif', 'webp', 'avif', 'bmp', 'dib', 'ico', 'cur', 'svg'])
const OFFICE_EXT = new Set(['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'])
const TEXT_EXT = new Set([
  'txt', 'text', 'md', 'markdown', 'mdx', 'rst', 'adoc', 'asciidoc', 'org', 'tex', 'bib', 'csv', 'tsv', 'psv',
  'json', 'jsonl', 'ndjson', 'json5', 'jsonc', 'geojson', 'xml', 'xsd', 'xsl', 'rss', 'atom', 'opml', 'plist',
  'html', 'htm', 'xhtml', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'config', 'properties', 'env', 'log',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'py', 'pyi', 'rb', 'go', 'rs', 'java', 'kt', 'kts',
  'swift', 'm', 'mm', 'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'hxx', 'cs', 'fs', 'vb', 'php', 'pl', 'pm',
  'lua', 'r', 'jl', 'scala', 'groovy', 'gradle', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'psm1', 'bat', 'cmd',
  'sql', 'graphql', 'gql', 'css', 'scss', 'sass', 'less', 'styl', 'vue', 'svelte', 'astro', 'dart', 'ex',
  'exs', 'erl', 'hrl', 'hs', 'elm', 'ml', 'mli', 'clj', 'cljs', 'edn', 'el', 'lisp', 'scm', 'rkt', 'vim',
  'zig', 'nim', 'v', 'sol', 'asm', 's', 'cmake', 'mk', 'nix', 'tf', 'hcl', 'proto', 'thrift', 'srt', 'vtt',
  'diff', 'patch', 'csl', 'ics', 'vcf', 'gitignore', 'gitattributes', 'editorconfig', 'npmrc', 'dockerfile',
  'makefile', 'lock', 'gemspec', 'podspec', 'cabal', 'sbt', 'pom', 'hbs', 'mustache', 'ejs', 'pug',
  'twig', 'liquid', 'j2', 'jinja', 'tpl', 'textile', 'wiki', 'pod', 'man', 'nfo', 'readme'
])
// What no model here reads, known by its type or name: said plainly rather
// than sent as noise.
const MEDIA_EXT = new Set([
  'mp3', 'wav', 'flac', 'ogg', 'oga', 'opus', 'm4a', 'aac', 'wma', 'aiff', 'aif', 'mid', 'midi',
  'mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'wmv', 'flv', 'mpg', 'mpeg', '3gp', 'ogv',
  'zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', 'lz', 'lzma', 'cab', 'iso', 'dmg', 'pkg',
  'deb', 'rpm', 'apk', 'ipa', 'jar', 'war', 'exe', 'dll', 'so', 'dylib', 'bin', 'msi', 'app', 'wasm',
  'doc', 'xls', 'ppt', 'rtf', 'pages', 'numbers', 'key', 'epub', 'mobi', 'heic', 'heif', 'tif', 'tiff',
  'psd', 'ai', 'eps', 'raw', 'cr2', 'nef', 'arw', 'dng', 'sqlite', 'db', 'gguf', 'safetensors', 'onnx',
  'ttf', 'otf', 'woff', 'woff2', 'torrent'
])

export function extensionOf (name) {
  const base = String(name || '').split(/[\\/]/).pop().toLowerCase()
  const dot = base.lastIndexOf('.')
  // "Dockerfile" and "Makefile" are their own kind.
  if (dot <= 0) return base
  return base.slice(dot + 1)
}

// A file's name as the chat shows it and the model reads it: no line breaks
// or control characters, which could make it look like part of the text.
export function cleanName (name) {
  let clean = ''
  for (const ch of String(name || '')) {
    const c = ch.codePointAt(0)
    clean += c < 32 || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029 ? ' ' : ch
  }
  clean = clean.replace(/ +/g, ' ').trim()
  return (clean || 'file').slice(0, 200)
}

function startsWith (head, bytes, at = 0) {
  if (head.length < at + bytes.length) return false
  for (let i = 0; i < bytes.length; i++) if (head[at + i] !== bytes[i]) return false
  return true
}

function ascii (head, at, length) {
  let out = ''
  for (let i = at; i < Math.min(head.length, at + length); i++) out += String.fromCharCode(head[i])
  return out
}

// What the first bytes say a file is, whatever its name.
export function sniff (head) {
  if (!(head instanceof Uint8Array) || head.length === 0) return null
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47])) return 'image'
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image'
  if (ascii(head, 0, 4) === 'GIF8') return 'image'
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP') return 'image'
  if (ascii(head, 4, 4) === 'ftyp' && /^(avif|avis)$/.test(ascii(head, 8, 4))) return 'image'
  if (ascii(head, 4, 4) === 'ftyp' && /^(heic|heix|hevc|mif1|msf1)$/.test(ascii(head, 8, 4))) return 'media'
  if (ascii(head, 0, 2) === 'BM' && head.length > 14) return 'image'
  if (startsWith(head, [0, 0, 1, 0]) || startsWith(head, [0, 0, 2, 0])) return 'image'
  // A PDF may have a few bytes before its header.
  if (ascii(head, 0, Math.min(head.length, 1024)).includes('%PDF-')) return 'pdf'
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04]) || startsWith(head, [0x50, 0x4b, 0x05, 0x06])) return 'zip'
  // Old Office files, and Office files locked with a password.
  if (startsWith(head, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'media'
  const media = [
    [0x49, 0x44, 0x33], [0x4f, 0x67, 0x67, 0x53], [0x66, 0x4c, 0x61, 0x43], [0x1a, 0x45, 0xdf, 0xa3],
    [0x1f, 0x8b], [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c], [0x52, 0x61, 0x72, 0x21], [0xfd, 0x37, 0x7a, 0x58, 0x5a],
    [0x42, 0x5a, 0x68], [0x28, 0xb5, 0x2f, 0xfd], [0x4d, 0x5a], [0x7f, 0x45, 0x4c, 0x46],
    [0xcf, 0xfa, 0xed, 0xfe], [0xce, 0xfa, 0xed, 0xfe], [0xfe, 0xed, 0xfa, 0xcf], [0xca, 0xfe, 0xba, 0xbe],
    [0x00, 0x61, 0x73, 0x6d], [0x47, 0x47, 0x55, 0x46], [0x77, 0x4f, 0x46, 0x46], [0x77, 0x4f, 0x46, 0x32],
    [0x49, 0x49, 0x2a, 0x00], [0x4d, 0x4d, 0x00, 0x2a]
  ]
  if (media.some((m) => startsWith(head, m))) return 'media'
  if (ascii(head, 0, 4) === 'RIFF' && /^(WAVE|AVI )$/.test(ascii(head, 8, 4))) return 'media'
  if (ascii(head, 4, 4) === 'ftyp') return 'media'
  if (ascii(head, 0, 15) === 'SQLite format 3') return 'media'
  if (ascii(head, 0, 8) === '!<arch>\n') return 'media'
  return null
}

// An SVG is text: it is a picture when it starts like one.
// After an XML declaration, comments and a doctype, read with indexOf: a
// pattern with nested repeats would take ages on a crafted start.
function isSvgText (text) {
  const s = text.slice(0, 4096)
  let i = 0
  for (;;) {
    while (i < s.length && ' \t\r\n\f'.includes(s[i])) i++
    const end = s.startsWith('<?', i)
      ? s.indexOf('?>', i + 2) + 2
      : s.startsWith('<!--', i)
        ? s.indexOf('-->', i + 4) + 3
        : s.slice(i, i + 9).toLowerCase() === '<!doctype'
          ? s.indexOf('>', i) + 1
          : 0
    if (end === 0) break
    // A declaration, comment or doctype that never ends.
    if (end < 3) return false
    i = end
  }
  return s.slice(i, i + 4).toLowerCase() === '<svg' && (i + 4 === s.length || ' \t\r\n\f>/'.includes(s[i + 4]))
}

// Pictures the page cannot open: a phone's HEIC, a TIFF, a camera's raw
// file, a Photoshop file. By their first bytes or their name.
const UNREAD_PICTURE_EXT = new Set(['heic', 'heif', 'tif', 'tiff', 'psd', 'raw', 'cr2', 'nef', 'arw', 'dng'])
function unreadPicture (ext, head) {
  if (UNREAD_PICTURE_EXT.has(ext)) return true
  if (!(head instanceof Uint8Array)) return false
  if (ascii(head, 4, 4) === 'ftyp' && /^(heic|heix|hevc|mif1|msf1)$/.test(ascii(head, 8, 4))) return true
  return startsWith(head, [0x49, 0x49, 0x2a, 0x00]) || startsWith(head, [0x4d, 0x4d, 0x00, 0x2a]) || ascii(head, 0, 4) === '8BPS'
}

/**
 * What a file is to AI Chat.
 * @param {{ name: string, type?: string, size?: number }} file
 * @param {Uint8Array} head Its first bytes, 4 KB or more.
 * @returns {{ kind: 'image'|'pdf'|'text'|'office'|'unsupported', reason?: string }}
 *   reason 'picture-kind': a picture, of a kind the page cannot open.
 */
export function fileKind (file, head) {
  const ext = extensionOf(file?.name)
  const type = String(file?.type || '').toLowerCase()
  if (Number(file?.size) > MAX_FILE_BYTES) return { kind: 'unsupported', reason: 'too-big' }
  if (Number(file?.size) === 0) return { kind: 'unsupported', reason: 'empty' }
  const sniffed = sniff(head)
  if (sniffed === 'pdf') return { kind: 'pdf' }
  if (sniffed === 'image') return { kind: 'image' }
  if (sniffed === 'zip') return OFFICE_EXT.has(ext) ? { kind: 'office' } : { kind: 'unsupported' }
  if (sniffed === 'media') return unreadPicture(ext, head) ? { kind: 'unsupported', reason: 'picture-kind' } : { kind: 'unsupported' }
  // Text from here on, or nothing AI Chat reads.
  const text = decodeText(head, { partial: true, known: TEXT_EXT.has(ext) || type.startsWith('text/') })
  // A picture by its name whose start this does not know: the browser may
  // still open it, and says so when it cannot.
  if (text === null) return IMAGE_EXT.has(ext) && ext !== 'svg' ? { kind: 'image' } : unreadPicture(ext, head) ? { kind: 'unsupported', reason: 'picture-kind' } : { kind: 'unsupported' }
  if (ext === 'svg' || type === 'image/svg+xml' || isSvgText(text)) return { kind: 'image', svg: true }
  if (MEDIA_EXT.has(ext) && !TEXT_EXT.has(ext)) return unreadPicture(ext, head) ? { kind: 'unsupported', reason: 'picture-kind' } : { kind: 'unsupported' }
  return { kind: 'text' }
}

// Control characters that text files do not have; tab, line breaks, form
// feed and escape (in logs) aside.
function controlShare (text) {
  if (!text) return 0
  let bad = 0
  const n = Math.min(text.length, 65536)
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i)
    if (c === 0) return 1
    if ((c < 32 && c !== 9 && c !== 10 && c !== 13 && c !== 12 && c !== 27) || c === 0xfffd) bad++
  }
  return bad / n
}

/**
 * Bytes as text: UTF-8 (with or without its mark), UTF-16 with its mark, or
 * for a file named as text, Windows-1252, which older tools still write.
 * null when they are not text.
 * @param {Uint8Array} bytes
 * @param {{ partial?: boolean, known?: boolean }} [opts] partial: the bytes
 *   are the start of a file and may end mid-character.
 */
export function decodeText (bytes, { partial = false, known = false } = {}) {
  if (!(bytes instanceof Uint8Array)) return null
  let text = null
  if (startsWith(bytes, [0xff, 0xfe]) || startsWith(bytes, [0xfe, 0xff])) {
    try {
      const le = bytes[0] === 0xff
      text = new TextDecoder(le ? 'utf-16le' : 'utf-16be', { fatal: true }).decode(bytes.subarray(2), { stream: partial })
    } catch { return null }
  } else {
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes, { stream: partial })
    } catch {
      if (!known) return null
      try { text = new TextDecoder('windows-1252').decode(bytes) } catch { return null }
    }
  }
  return controlShare(text) > 0.01 ? null : text
}

// Tokens a text takes, on the high side: about 3.5 bytes a token for the
// models PeerSky runs, fewer for languages written in other scripts.
export function textTokens (text) {
  return Math.ceil(utf8Length(text) / 3.5)
}

export function utf8Length (text) {
  const s = String(text || '')
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x80) n += 1
    else if (c < 0x800) n += 2
    else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++ } else n += 3
  }
  return n
}

// Tokens a picture takes. Vision models cut a picture into squares of 28
// pixels or so, each a token; a few read any picture as 256 or 576.
export function pictureTokens (width, height) {
  const w = Math.max(1, Number(width) || 1)
  const h = Math.max(1, Number(height) || 1)
  return Math.max(576, Math.ceil(w / 28) * Math.ceil(h / 28)) + 16
}

// The longest side pictures may have so that `count` of them fit in
// `tokens`, between MIN_PICTURE_SIDE and PICTURE_SIDE.
export function pictureSide (count, tokens) {
  if (!(count > 0)) return PICTURE_SIDE
  const each = Math.max(0, tokens) / count
  let side = PICTURE_SIDE
  while (side > MIN_PICTURE_SIDE && pictureTokens(side, side) > each) side -= 56
  return Math.max(MIN_PICTURE_SIDE, side)
}

// A picture's size once its longer side is at most `side`.
export function scaledSize (width, height, side) {
  const scale = Math.min(1, side / Math.max(width, height, 1))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

// A file's text as the model reads it, named, and marked when cut short.
export function fileBlock (name, text, cut = false) {
  const title = cleanName(name)
  return `--- File: ${title}${cut ? ' (cut short)' : ''} ---\n${text}\n--- End of ${title} ---`
}

// Text cut to about this many tokens, at a line end when there is one near.
export function cutText (text, tokens) {
  const s = String(text || '')
  let end = Math.min(s.length, Math.floor(tokens * 3.5))
  // Characters outside ASCII take more bytes, so more tokens: cut further.
  while (end > 0 && textTokens(s.slice(0, end)) > tokens) end = Math.floor(end * 0.9)
  const line = s.lastIndexOf('\n', end)
  if (line > end * 0.8) end = line
  // Never between the two halves of an emoji.
  const c = s.charCodeAt(end - 1)
  if (c >= 0xd800 && c <= 0xdbff) end--
  return s.slice(0, end)
}

/**
 * The budget a question with files has, after the system message, the
 * conversation and room for the answer.
 * @param {object} o
 * @param {number} o.contextTokens What the model reads at once.
 * @param {number} o.usedTokens The system message and conversation, without files.
 * @param {boolean} o.remote Whether the request may go to another device.
 * @param {number} o.usedBytes The request's size without files.
 */
export function budgetFor ({ contextTokens = 8192, usedTokens = 0, remote = false, usedBytes = 0 } = {}) {
  const context = Number.isInteger(contextTokens) && contextTokens >= 512 ? contextTokens : 8192
  const answer = Math.min(2048, Math.floor(context / 4))
  // A tenth kept back: the estimate is rough, and chat templates add tokens.
  const tokens = Math.floor((context - answer) * 0.9) - usedTokens
  const bytes = (remote ? MAX_REMOTE_BYTES : MAX_LOCAL_BYTES) - usedBytes
  return { tokens: Math.max(0, tokens), bytes: Math.max(0, bytes), parts: MAX_PARTS - 1, text: MAX_MESSAGE_TEXT }
}

/**
 * Where a chat starts so its words fit beside the answer: the oldest
 * messages are left out first, and it starts at a question. The question
 * being asked always goes. A long chat sent whole was more than the model
 * reads at once, and every question after it failed, however short.
 * @param {Array<{ role: string, text: string }>} chat
 * @param {object} o
 * @param {number} o.last The question being asked, which always goes.
 * @param {number} o.usedTokens The system message and what PeerSky adds.
 * @param {number} o.answerTokens An answer longer than most (a site's)
 *   takes its extra room from the chat.
 */
export function firstKept (chat, { last = chat.length - 1, contextTokens = 8192, usedTokens = 0, answerTokens = 0 } = {}) {
  const room = budgetFor({ contextTokens, usedTokens: usedTokens + Math.max(0, answerTokens - 2048) }).tokens
  let from = Math.max(0, last)
  let used = 0
  for (let i = chat.length - 1; i >= 0; i--) {
    used += textTokens(chat[i].text) + 8
    if (used > room && i < last) break
    if (chat[i].role === 'user' && i <= last) from = i
  }
  return from
}

// --- Long files: the parts that matter ---

// A long file's start (title, abstract) is always read, up to this share of
// its room.
const HEAD_SHARE = 0.3
const MAX_HEAD_TOKENS = 900
// Passages are paragraphs, joined or split to about this size.
const PASSAGE_CHARS = 700
const MIN_PASSAGE_CHARS = 160
const PAGE_MARK = /\[Page (\d+)\]\n/g
const GAP = '[...]'
const STOP = new Set(('the and for are but not you all any can had her was one our out has his how its may new now old see two who did get him let put say she too use what when where which with this that from have they will your about there their would could should into than them then these those some such only also more most other over after before because between does done each just like make many much very well were while whom why yes yet tell give show explain summarize summarise describe please paper pdf file document text page pages article read').split(' '))

function stemOf (word) {
  let w = word
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3)
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2)
  else if (w.length > 4 && w.endsWith('es')) w = w.slice(0, -2)
  else if (w.length > 3 && w.endsWith('s')) w = w.slice(0, -1)
  return w
}

/** The words of a question worth matching, stemmed. */
export function questionTerms (question) {
  const out = []
  for (const m of String(question || '').toLowerCase().slice(0, 2000).matchAll(/[\p{L}\p{N}]{3,}/gu)) {
    if (STOP.has(m[0])) continue
    const w = stemOf(m[0])
    if (!out.includes(w)) out.push(w)
  }
  return out.slice(0, 40)
}

// A file's text as passages in reading order: { page, text }. Pages come
// from the [Page N] lines PDFs are read with.
export function passagesOf (text) {
  const s = String(text || '')
  const pages = []
  let last = 0
  let page = 0
  for (const m of s.matchAll(PAGE_MARK)) {
    if (m.index > last) pages.push({ page, body: s.slice(last, m.index) })
    page = Number(m[1])
    last = m.index + m[0].length
  }
  pages.push({ page, body: s.slice(last) })
  const out = []
  for (const { page, body } of pages) {
    let buf = ''
    const flush = () => { if (buf.trim()) out.push({ page, text: buf.trim() }); buf = '' }
    for (const para of body.split(/\n[ \t]*\n/)) {
      let rest = para.trim()
      while (rest.length > PASSAGE_CHARS * 1.5) {
        // A long paragraph is cut at a sentence or line end near the size.
        let cut = Math.max(rest.lastIndexOf('. ', PASSAGE_CHARS), rest.lastIndexOf('\n', PASSAGE_CHARS))
        if (cut < PASSAGE_CHARS / 2) cut = PASSAGE_CHARS
        flush()
        buf = rest.slice(0, cut + 1)
        flush()
        rest = rest.slice(cut + 1).trim()
      }
      if (!rest) continue
      if (buf && buf.length + rest.length > PASSAGE_CHARS) flush()
      buf = buf ? buf + '\n\n' + rest : rest
      if (buf.length >= MIN_PASSAGE_CHARS && buf.length >= PASSAGE_CHARS * 0.6) flush()
    }
    flush()
  }
  return out
}

/**
 * The parts of a long text that fit `tokens`: its start, then the passages
 * that best match the question (a simple word match, no model), in reading
 * order, with [...] where text was left out and [Page N] where a page
 * starts. A question with no words to match (summarize this) gets passages
 * from across the file.
 * @returns {{ text: string, share: number, pages: number, matched: boolean } | null}
 *   share: how much of the text it is, 0 to 1; pages: how many pages the
 *   text has (0 when it has none).
 */
export function pickPassages (text, question, tokens) {
  const all = passagesOf(text)
  if (!all.length || tokens < MIN_CUT_TOKENS) return null
  const cost = all.map((p) => textTokens(p.text) + 3)
  const total = cost.reduce((a, b) => a + b, 0)
  const pages = all.reduce((n, p) => Math.max(n, p.page), 0)
  const chosen = new Set()
  let left = tokens - 8
  // The start: title and abstract.
  const head = Math.min(Math.floor(tokens * HEAD_SHARE), MAX_HEAD_TOKENS)
  for (let i = 0, used = 0; i < all.length && used + cost[i] <= head; i++) {
    chosen.add(i)
    used += cost[i]
    left -= cost[i]
  }
  if (!chosen.size) {
    // A first passage bigger than the start's share is cut to it.
    const first = cutText(all[0].text, Math.max(64, head - 3))
    all[0] = { ...all[0], text: first }
    cost[0] = textTokens(first) + 3
    chosen.add(0)
    left -= cost[0]
  }
  const terms = questionTerms(question)
  const words = all.map((p) => (p.text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).map(stemOf))
  const avg = words.reduce((n, w) => n + w.length, 0) / words.length || 1
  const df = new Map(terms.map((t) => [t, words.filter((w) => w.includes(t)).length]))
  const score = words.map((w) => {
    let sum = 0
    for (const t of terms) {
      const tf = w.reduce((n, x) => n + (x === t ? 1 : 0), 0)
      if (!tf) continue
      const idf = Math.log(1 + (all.length - df.get(t) + 0.5) / (df.get(t) + 0.5))
      sum += idf * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * w.length / avg))
    }
    return sum
  })
  const matched = score.some((x) => x > 0)
  // Best match first; passages that match nothing go after, spread across
  // the file, a summing up near its end first.
  const spread = (i) => {
    const t = all[i].text.slice(0, 80).toLowerCase()
    return /^(?:\d+\.?\s*)?(?:abstract|summary|conclusions?|discussion|results|introduction)\b/.test(t) ? -1 : (i * 7919) % all.length
  }
  const order = all.map((_, i) => i).filter((i) => !chosen.has(i))
    .sort((a, b) => (score[b] - score[a]) || (score[a] === 0 ? spread(a) - spread(b) : a - b))
  for (const i of order) {
    if (cost[i] > left) continue
    chosen.add(i)
    left -= cost[i]
  }
  const parts = []
  let lastPage = 0
  let prev = -1
  let used = 0
  for (const i of [...chosen].sort((a, b) => a - b)) {
    if (prev !== -1 && i !== prev + 1) parts.push(GAP)
    if (all[i].page && all[i].page !== lastPage) parts.push(`[Page ${all[i].page}]`)
    parts.push(all[i].text)
    lastPage = all[i].page || lastPage
    prev = i
    used += cost[i]
  }
  if (prev !== all.length - 1) parts.push(GAP)
  return { text: parts.join('\n'), share: Math.min(1, used / total), pages, matched: matched && terms.length > 0 }
}

/**
 * Which files go with a question, within the budget. The smallest go first,
 * so one long file cannot crowd out many short ones. Each text file that did
 * not fit whole then goes in part, an even share of the room left each: its
 * start and the passages that best match the question (pickPassages). A
 * PDF's pages as pictures come last. The rest wait for a model that reads
 * more at once. What goes keeps the order it was attached in.
 * @param {Array<{ name: string, kind: 'text'|'image', text?: string, dataUrl?: string, width?: number, height?: number, page?: number }>} items
 * @param {{ tokens: number, bytes: number, parts: number, text: number }} budget
 * @param {{ question?: string }} [opts] The question the files go with.
 * @returns {{ take: Array<object>, cut: string[], read: Array<object>, left: string[], rest: object }}
 *   take: the items that go, one read in part with its shorter text and
 *   cut: true. cut: files read only in part when attached. read: the long
 *   files read in part here, { name, share, pages, matched } (pickPassages).
 *   rest: the budget they leave, for older files.
 */
export function planFiles (items, budget, { question = '' } = {}) {
  let { tokens, bytes, parts, text: chars } = budget
  const cost = items.map((item) => {
    // A picture is named in the text too (messageContent).
    if (item.kind === 'image') return { tokens: pictureTokens(item.width, item.height) + textTokens(cleanName(item.name)) + 2, bytes: String(item.dataUrl || '').length + utf8Length(cleanName(item.name)) + 64, chars: cleanName(item.name).length + 2, parts: 1 }
    const block = fileBlock(item.name, item.text || '', item.cut === true)
    return { tokens: textTokens(block) + 4, bytes: Math.ceil(utf8Length(block) * 1.1) + 16, chars: block.length + 2, parts: 0 }
  })
  const chosen = new Map()
  const cut = []
  const read = []
  // A PDF's pages as pictures go after every file's text: the words of a
  // paper matter more than pictures of its pages.
  const bySize = items.map((_, i) => i).filter((i) => !items[i].page).sort((a, b) => cost[a].tokens - cost[b].tokens || a - b)
  for (const i of bySize) {
    const c = cost[i]
    if (c.tokens > tokens || c.bytes > bytes || c.chars > chars || c.parts > parts) continue
    chosen.set(i, items[i])
    // Read in part already: a file longer than the message box keeps.
    if (items[i].cut === true) cut.push(items[i].name)
    tokens -= c.tokens
    bytes -= c.bytes
    chars -= c.chars
    parts -= c.parts
  }
  // Texts that did not fit whole: the parts that matter most to the
  // question, each long file an even share of the room left.
  const long = [...items.entries()].filter(([i, item]) => !chosen.has(i) && item.kind !== 'image')
  for (const [n, [i, item]] of long.entries()) {
    const room = Math.min(tokens - 32, Math.floor(bytes / 4.4) - 32, Math.floor((chars - 200) / 3.5))
    const share = Math.floor(room / (long.length - n)) - textTokens(fileBlock(item.name, '', true)) - 4
    if (share < MIN_CUT_TOKENS) break
    const picked = pickPassages(item.text || '', question, share)
    if (!picked?.text.trim()) continue
    const block = fileBlock(item.name, picked.text, true)
    chosen.set(i, { ...item, text: picked.text, cut: true })
    read.push({ name: item.name, share: picked.share, pages: picked.pages || 0, matched: picked.matched })
    tokens -= textTokens(block) + 4
    bytes -= Math.ceil(utf8Length(block) * 1.1) + 16
    chars -= block.length + 2
  }
  // Then a PDF's pages as pictures, with what is left.
  const pagesBySize = items.map((_, i) => i).filter((i) => items[i].page).sort((a, b) => cost[a].tokens - cost[b].tokens || a - b)
  for (const i of pagesBySize) {
    const c = cost[i]
    if (c.tokens > tokens || c.bytes > bytes || c.chars > chars || c.parts > parts) continue
    chosen.set(i, items[i])
    tokens -= c.tokens
    bytes -= c.bytes
    chars -= c.chars
    parts -= c.parts
  }
  const take = []
  const left = []
  for (const [i, item] of items.entries()) {
    if (chosen.has(i)) take.push(chosen.get(i))
    else left.push(item.name)
  }
  return { take, cut, read, left, rest: { tokens: Math.max(0, tokens), bytes: Math.max(0, bytes), parts, text: Math.max(0, chars) } }
}

// "s.pdf, page 3" as its file and page.
function pageOf (name) {
  const m = /^(.*), page (\d+)$/.exec(name)
  return m ? { file: m[1], page: Number(m[2]) } : null
}

/**
 * What a question's note says about its files, one short line each: the
 * long files read in part, the files left out (each named once), and the
 * pages of a PDF that did not go as pictures. gone: pictures from earlier
 * in the chat whose copies are no longer kept.
 * @param {{ left?: string[], cut?: string[], read?: Array<{ name: string, share: number, pages: number, matched: boolean }>, noVision?: string[], gone?: string[] }} notes
 * @param {{ moreContext?: number, files?: number }} [opts] moreContext:
 *   how many tokens the model and this computer could read at once.
 */
export function fileNoteLines ({ left = [], cut = [], read = [], noVision = [], gone = [], room = null } = {}, { moreContext = 0 } = {}) {
  const lines = []
  // What the model did not read so that the files would fit.
  const skipped = Number.isInteger(room?.messages) && room.messages > 0 ? room.messages : 0
  const unread = [
    ...(skipped ? [skipped === 1 ? 'the oldest message of this chat' : `the ${skipped} oldest messages of this chat`] : []),
    ...(room?.memory ? ['what it remembers of other chats'] : [])
  ]
  if (unread.length) lines.push(`To make room for ${left.length ? 'what fit' : 'this'}, the model did not read ${unread.join(' or ')}.`)
  const unique = (list) => [...new Set(list.map(cleanName))]
  const more = moreContext > 0
    ? ` Your model and this computer can read more at once: raise Context length to ${moreContext.toLocaleString('en-US')} in Settings > AI / LLMs.`
    : ''
  for (const [n, r] of read.entries()) {
    const name = cleanName(r.name)
    const what = read.length > 1 ? name : (r.pages ? 'This PDF' : 'This file')
    const how = r.matched ? 'the parts that best match your question' : 'its start and parts from across it'
    const much = r.pages
      ? `about ${Math.max(1, Math.round(r.share * r.pages))} of ${r.pages} pages`
      : `about ${Math.max(1, Math.round(r.share * 100))}% of it`
    // A bigger context is said once, on the last of them.
    lines.push(`${what} is long, so the model read ${how} (${much}).${n === read.length - 1 ? more : ''}`)
  }
  const cutNames = unique(cut)
  if (cutNames.length) lines.push(`${nameList(cutNames)} ${cutNames.length > 1 ? 'were' : 'was'} cut short to fit what the model reads at once.`)
  const pages = new Map()
  const whole = []
  for (const name of left) {
    const p = pageOf(name)
    if (p) pages.set(p.file, [...(pages.get(p.file) || []), p.page])
    else whole.push(name)
  }
  const wholeNames = unique(whole)
  if (wholeNames.length) lines.push(`${nameList(wholeNames)} did not fit what the model reads at once, so the model did not see ${wholeNames.length > 1 ? 'them' : 'it'}.`)
  for (const [file, list] of pages) {
    const name = cleanName(file)
    // Its text went (or was named above): only the pictures of its pages are missing.
    if (wholeNames.includes(name)) continue
    lines.push(`Pictures of ${list.length === 1 ? 'a page' : `${list.length} pages`} of ${name} did not fit, so the model went by its text.`)
  }
  const noVisionNames = unique(noVision)
  if (noVisionNames.length) lines.push(`${nameList(noVisionNames)}: this model does not read pictures, so ${noVisionNames.length > 1 ? 'they were' : 'it was'} left out.`)
  const goneNames = unique(gone)
  if (goneNames.length) lines.push(`${nameList(goneNames)} from earlier ${goneNames.length > 1 ? 'are' : 'is'} no longer kept, so the model went by what it said about ${goneNames.length > 1 ? 'them' : 'it'}.`)
  return lines
}

/**
 * The pictures of earlier questions that go again with a follow-up: the
 * newest EARLIER_PICTURES, the latest question's first, each question's in
 * the order attached.
 * @param {Array<Array<object>>} questions Each earlier question's files as
 *   the chat keeps them (cleanAttached), the oldest question first.
 * @returns {Set<object>} The files picked.
 */
export function picturesAgain (questions, count = EARLIER_PICTURES) {
  const picked = new Set()
  for (const files of [...questions].reverse()) {
    for (const f of files || []) {
      if (picked.size >= count) return picked
      if (f?.kind === 'image') picked.add(f)
    }
  }
  return picked
}

/**
 * What the model is told of earlier files that do not go with a question,
 * so it answers from what it said about them rather than that it cannot
 * see them. '' for none.
 * @param {Array<{ name: string, kind: string }>} files
 */
export function earlierNote (files) {
  if (!files.length) return ''
  const many = files.length > 1
  const what = files.every((f) => f.kind === 'image') ? 'picture' : 'file'
  return `[Earlier ${what}${many ? 's' : ''} ${nameList(files.map((f) => f.name))} ${many ? 'were' : 'was'} not sent again; if asked about ${many ? 'them' : 'it'}, answer from what you said before]`
}

/**
 * A user message's content with its files: text alone, or with pictures a
 * list of parts, the text first.
 * @param {string} prompt
 * @param {Array<object>} items As planFiles takes them.
 * @param {string} [note] A word on earlier files first (earlierNote).
 */
export function messageContent (prompt, items = [], note = '') {
  const texts = items.filter((i) => i.kind !== 'image').map((i) => fileBlock(i.name, i.text || '', i.cut === true))
  const pictures = items.filter((i) => i.kind === 'image')
  // Which picture is which, since the model gets them after the text.
  const names = pictures.length ? `Pictures, in the order they come: ${pictures.map((p) => cleanName(p.name)).join('; ')}` : ''
  const words = String(prompt || '')
  // Pictures alone, with no question: what is in them.
  const question = words || (pictures.length && !texts.length ? (pictures.length === 1 ? 'What is in this picture?' : 'What is in these pictures?') : '')
  const text = [note, ...texts, names, question].filter(Boolean).join('\n\n')
  if (!pictures.length) return text
  return [{ type: 'text', text }, ...pictures.map((p) => ({ type: 'image_url', image_url: { url: p.dataUrl } }))]
}

// --- What the chat shows of a question's files, and keeps ---

// A picture's small copy, made here and kept with the chat: this many
// pixels on its longer side at most, and this long as a data URL.
export const THUMB_SIDE = 320
export const MAX_THUMB_CHARS = 64 * 1024
// All the small copies one chat keeps. Past this, older pictures keep only
// their name and size.
export const MAX_CHAT_THUMB_CHARS = 2 * 1024 * 1024
// What the bigger view shows of a file's text.
export const MAX_VIEW_TEXT = 100 * 1000
const THUMB_URL = /^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/
// A media id (media.js mediaId).
const MEDIA_ID = /^[a-z0-9-]{4,40}$/
const KEPT_KINDS = new Set(['image', 'pdf', 'text', 'office', 'file'])

/** "12 KB", "148 MB", "1.2 GB", '' for no size. */
export function sizeText (bytes) {
  const n = Number(bytes)
  if (!(n > 0)) return ''
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`
  if (n < 1024 ** 2) return `${Math.max(1, Math.round(n / 1024))} KB`
  return `${Math.round(n / 1024 ** 2)} MB`
}

/** What a file is, in a word: its extension in capitals ("PDF", "DOCX"). */
export function typeText (name, kind) {
  const ext = extensionOf(name)
  if (/^[a-z0-9]{1,5}$/.test(ext) && ext !== String(name || '').toLowerCase()) return ext.toUpperCase()
  return kind === 'image' ? 'Picture' : kind === 'pdf' ? 'PDF' : 'File'
}

/**
 * The files a question went with, as the chat shows and keeps them: name,
 * kind, size, a picture's small copy when it is one made here, and the id
 * of its copy kept with the chat (media.js). Anything else is left out, so
 * a kept chat can never point a picture elsewhere.
 */
export function cleanAttached (list) {
  return (Array.isArray(list) ? list : []).flatMap((f) => {
    if (!f || typeof f.name !== 'string') return []
    const out = { name: cleanName(f.name), kind: KEPT_KINDS.has(f.kind) ? f.kind : 'file' }
    if (Number.isSafeInteger(f.size) && f.size > 0) out.size = f.size
    if (typeof f.thumb === 'string' && f.thumb.length <= MAX_THUMB_CHARS && THUMB_URL.test(f.thumb)) out.thumb = f.thumb
    if (out.kind === 'image' && typeof f.media === 'string' && MEDIA_ID.test(f.media)) out.media = f.media
    return [out]
  })
}

/**
 * A chat's messages with their pictures' small copies within `max` all
 * together, the newest kept: older ones keep their name and size. The same
 * list when all fit.
 */
export function withThumbsWithin (messages, max = MAX_CHAT_THUMB_CHARS) {
  if (!Array.isArray(messages)) return messages
  let used = 0
  let out = messages
  for (let i = messages.length - 1; i >= 0; i--) {
    const files = messages[i]?.files
    if (!Array.isArray(files) || !files.some((f) => f?.thumb)) continue
    const kept = files.map((f) => {
      if (!f?.thumb) return f
      used += f.thumb.length
      if (used <= max) return f
      const { thumb, ...rest } = f
      return rest
    })
    if (kept.every((f, n) => f === files[n])) continue
    if (out === messages) out = [...messages]
    out[i] = { ...messages[i], files: kept }
  }
  return out
}

/**
 * Names in a short line: "a.pdf", "a.pdf and b.png", "a.pdf, b.png and 3 more".
 * @param {string[]} names
 */
export function nameList (names, most = 3) {
  const list = names.map(cleanName)
  if (list.length <= 1) return list[0] || ''
  if (list.length <= most) return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]
  return list.slice(0, most).join(', ') + ` and ${list.length - most} more`
}
