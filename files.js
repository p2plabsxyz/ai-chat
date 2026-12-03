// Reads files attached in AI Chat into what a model reads: pictures as PNG or
// JPEG, and the text of PDFs, Office files and text files. What kind a file
// is and what fits is decided in attachments.js; this part needs a browser.

import {
  KEPT_SIDE, MAX_FILE_TEXT, MAX_PIXELS, MAX_THUMB_CHARS, PICTURE_SIDE, THUMB_SIDE, cleanName, decodeText, extensionOf, fileKind, scaledSize
} from './attachments.js'
import { officeText, OfficeError } from './office.js'

// Text files are read up to this size: far more than a model reads at once.
const MAX_TEXT_READ = 4 * 1024 * 1024
// A PNG or JPEG up to this size goes as it is when it is small enough.
const KEEP_BYTES = 2 * 1024 * 1024
// An SVG is drawn this large on its longer side.
const SVG_SIDE = 1024
// PDF pages: text from at most this many, and as pictures for models that
// read them, at most this many pages of one PDF, this large.
const MAX_PDF_PAGES = 2000
const PDF_PICTURE_PAGES = 8
const PDF_PAGE_SIDE = 1280
// Pages checked for pictures and drawings, past those with little text.
const PDF_LOOK_PAGES = 60
// A PDF that takes longer than this to read is given up on.
const PDF_TIME = 90 * 1000

/** Why a file was not attached; `kind` groups them for one line. */
export class FileProblem extends Error {
  constructor (name, kind) {
    super(`${name}: ${kind}`)
    this.name = 'FileProblem'
    this.file = name
    this.kind = kind
  }
}

function sniffImage (head) {
  if (head[0] === 0x89 && head[1] === 0x50) return 'image/png'
  if (head[0] === 0xff && head[1] === 0xd8) return 'image/jpeg'
  return ''
}

function readDataUrl (blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = () => reject(r.error || new Error('The file could not be read'))
    r.readAsDataURL(blob)
  })
}

// Load events, not decode(), which may never settle in a tab that is not
// shown.
function loadImage (src) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('The picture could not be opened'))
    image.src = src
  })
}

// A picture drawn again as a JPEG of the given size, on white where it was
// see-through: llama.cpp reads PNG, JPEG and GIF, and not WebP or AVIF.
function drawJpeg (image, width, height, quality = 0.9) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(image, 0, 0, width, height)
  const url = canvas.toDataURL('image/jpeg', quality)
  canvas.width = canvas.height = 0
  return url
}

async function readPicture (file, name, head, svg) {
  const url = URL.createObjectURL(file)
  try {
    let image
    try { image = await loadImage(url) } catch { throw new FileProblem(name, 'unreadable') }
    let w = image.naturalWidth
    let h = image.naturalHeight
    // An SVG with no size of its own is drawn square.
    if (svg && !(w > 0 && h > 0)) { w = SVG_SIDE; h = SVG_SIDE }
    if (!(w > 0 && h > 0)) throw new FileProblem(name, 'unreadable')
    if (w * h > MAX_PIXELS) throw new FileProblem(name, 'too-big')
    const side = svg ? SVG_SIDE : PICTURE_SIDE
    // An SVG is drawn at SVG_SIDE however small it says it is: it stays sharp.
    const size = svg ? scaledSize(w * 64, h * 64, side) : scaledSize(w, h, side)
    const type = sniffImage(head)
    if (!svg && type && size.width === w && size.height === h && file.size <= KEEP_BYTES) {
      return { kind: 'image', name, dataUrl: await readDataUrl(new Blob([file], { type })), width: w, height: h }
    }
    return { kind: 'image', name, dataUrl: drawJpeg(image, size.width, size.height), width: size.width, height: size.height }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * A picture already read, drawn again as a JPEG at most `side` on its
 * longer side: smaller, so that many fit what the model reads at once, or
 * at its size, in fewer bytes than a PNG.
 */
export async function shrinkPicture (item, side) {
  const image = await loadImage(item.dataUrl)
  const size = scaledSize(item.width, item.height, side)
  return { ...item, dataUrl: drawJpeg(image, size.width, size.height, 0.85), width: size.width, height: size.height }
}

/**
 * A picture's small copy, for the chat to show and keep: a JPEG at most
 * THUMB_SIDE on its longer side and MAX_THUMB_CHARS long, or ''.
 */
export async function thumbOf (item) {
  const image = await loadImage(item.dataUrl)
  const size = scaledSize(image.naturalWidth, image.naturalHeight, THUMB_SIDE)
  for (const quality of [0.8, 0.6]) {
    const url = drawJpeg(image, size.width, size.height, quality)
    if (url.length <= MAX_THUMB_CHARS) return url
  }
  return ''
}

/**
 * A sent picture's copy to keep with the chat (media.js 'sent'): a JPEG at
 * most KEPT_SIDE on its longer side, as { bytes, width, height }.
 */
export async function keptCopy (item) {
  const image = await loadImage(item.dataUrl)
  const { width, height } = scaledSize(image.naturalWidth, image.naturalHeight, KEPT_SIDE)
  const url = drawJpeg(image, width, height, 0.85)
  const raw = atob(url.slice(url.indexOf(',') + 1))
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return { bytes, width, height }
}

/** A kept picture (a Blob, or a small copy's data URL) as a model reads it. */
export async function keptPicture (name, source) {
  const dataUrl = typeof source === 'string' ? source : await readDataUrl(source)
  const image = await loadImage(dataUrl)
  return { kind: 'image', name, dataUrl, width: image.naturalWidth, height: image.naturalHeight }
}

async function readText (file, name) {
  const bytes = new Uint8Array(await file.slice(0, MAX_TEXT_READ).arrayBuffer())
  const partial = file.size > MAX_TEXT_READ
  // Known to be text by its start: a later part that is not UTF-8 is read
  // the way older Windows tools wrote it.
  const text = decodeText(bytes, { partial, known: true })
  if (text === null) throw new FileProblem(name, 'unsupported')
  if (!text.trim()) throw new FileProblem(name, 'empty')
  const cut = partial || text.length > MAX_FILE_TEXT
  return { kind: 'text', name, text: text.slice(0, MAX_FILE_TEXT), cut }
}

async function readOffice (file, name, ext) {
  let text
  try {
    text = await officeText(new Uint8Array(await file.arrayBuffer()), ext)
  } catch (err) {
    if (err instanceof OfficeError && err.code === 'ERR_OFFICE_LOCKED') throw new FileProblem(name, 'locked')
    if (err instanceof OfficeError && err.code === 'ERR_OFFICE_SIZE') throw new FileProblem(name, 'too-big')
    // Anything else Office files can hold that is not read safely here.
    throw new FileProblem(name, 'unsupported')
  }
  if (!text.trim()) throw new FileProblem(name, 'no-text')
  return { kind: 'text', name, text: text.slice(0, MAX_FILE_TEXT), cut: text.length > MAX_FILE_TEXT }
}

let pdfjs = null
function loadPdfjs () {
  if (!pdfjs) {
    pdfjs = import('./vendor/pdfjs/pdf.min.mjs').then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href
      return lib
    })
    pdfjs.catch(() => { pdfjs = null })
  }
  return pdfjs
}

// What draws a page: pictures, or many lines and shapes (a chart, a diagram).
function drawsPictures (lib, ops) {
  const { OPS } = lib
  const images = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject,
    OPS.paintImageXObjectRepeat, OPS.paintInlineImageXObjectGroup, OPS.paintImageMaskXObjectGroup])
  let paths = 0
  for (const fn of ops.fnArray) {
    if (images.has(fn)) return true
    if (fn === OPS.constructPath && ++paths >= 40) return true
  }
  return false
}

async function readPdfDoc (lib, doc, name, vision) {
  const count = Math.min(doc.numPages, MAX_PDF_PAGES)
  let text = ''
  const pages = []
  for (let i = 1; i <= count && text.length < MAX_FILE_TEXT; i++) {
    const page = await doc.getPage(i)
    const content = await page.getTextContent()
    let words = ''
    for (const item of content.items) {
      if (typeof item.str !== 'string') continue
      words += item.str + (item.hasEOL ? '\n' : '')
    }
    // Line by line: a pattern for spaces before a line end is slow on a
    // page made of spaces.
    words = words.split('\n').map((line) => line.trimEnd()).join('\n').trim()
    if (words) text += (count > 1 ? `\n[Page ${i}]\n` : '') + words + '\n'
    // Pages worth seeing: a scan has little text; others draw pictures.
    if (vision && pages.length < PDF_PICTURE_PAGES) {
      const little = words.replace(/\s+/g, '').length < 50
      if (little || (i <= PDF_LOOK_PAGES && drawsPictures(lib, await page.getOperatorList()))) pages.push(i)
    }
    page.cleanup()
  }
  const items = []
  if (text.trim()) {
    const cut = text.length > MAX_FILE_TEXT || count < doc.numPages
    items.push({ kind: 'text', name, text: text.trim().slice(0, MAX_FILE_TEXT), cut })
  }
  for (const i of pages) {
    const page = await doc.getPage(i)
    const base = page.getViewport({ scale: 1 })
    const scale = Math.min(4, PDF_PAGE_SIDE / Math.max(base.width, base.height, 1))
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.floor(viewport.width))
    canvas.height = Math.max(1, Math.floor(viewport.height))
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    // Forms and links are left out: only what the page itself shows.
    await page.render({ canvasContext: ctx, canvas, viewport, annotationMode: lib.AnnotationMode.DISABLE }).promise
    items.push({ kind: 'image', name: `${name}, page ${i}`, page: i, dataUrl: canvas.toDataURL('image/jpeg', 0.85), width: canvas.width, height: canvas.height })
    canvas.width = canvas.height = 0
    page.cleanup()
  }
  return items
}

async function readPdf (file, name, vision) {
  let lib
  try { lib = await loadPdfjs() } catch { throw new FileProblem(name, 'unreadable') }
  const vendor = new URL('./vendor/pdfjs/', import.meta.url).href
  const task = lib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    // PDF.js runs no script in a PDF outside its viewer, and 6.x has no
    // eval at all; both are said here in case a later version changes that.
    isEvalSupported: false,
    enableScripting: false,
    enableXfa: false,
    cMapUrl: vendor + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: vendor + 'standard_fonts/',
    wasmUrl: vendor + 'wasm/',
    iccUrl: vendor + 'iccs/',
    // Pictures in a PDF larger than this are skipped: memory, not detail.
    maxImageSize: 64 * 1024 * 1024
  })
  let timer
  const late = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new FileProblem(name, 'too-slow')), PDF_TIME)
  })
  try {
    const doc = await Promise.race([task.promise, late])
    const items = await Promise.race([readPdfDoc(lib, doc, name, vision), late])
    if (!items.length) throw new FileProblem(name, vision ? 'no-text' : 'no-text-scan')
    return items
  } catch (err) {
    if (err instanceof FileProblem) throw err
    if (err?.name === 'PasswordException') throw new FileProblem(name, 'locked')
    throw new FileProblem(name, 'unreadable')
  } finally {
    clearTimeout(timer)
    task.destroy().catch(() => {})
  }
}

/**
 * Reads one file for a question.
 * @param {File} file
 * @param {{ vision: boolean }} o Whether the model reads pictures.
 * @returns {Promise<{ kind: string, items: Array<object> }>} kind: image,
 *   pdf, text or office; items as attachments.js planFiles takes them.
 * @throws {FileProblem}
 */
export async function readFile (file, { vision }) {
  const name = cleanName(file?.name)
  let head
  try {
    head = new Uint8Array(await file.slice(0, 8192).arrayBuffer())
  } catch {
    // A folder dropped in, or a file that went away.
    throw new FileProblem(name, file?.size === 0 && !file?.type ? 'folder' : 'unreadable')
  }
  const what = fileKind(file, head)
  const ext = extensionOf(file.name)
  if (what.kind === 'unsupported') throw new FileProblem(name, what.reason || 'unsupported')
  if (what.kind === 'image') {
    if (!vision) throw new FileProblem(name, 'no-vision')
    return { kind: 'image', items: [await readPicture(file, name, head, what.svg === true)] }
  }
  if (what.kind === 'pdf') return { kind: 'pdf', items: await readPdf(file, name, vision) }
  if (what.kind === 'office') return { kind: 'office', items: [await readOffice(file, name, ext)] }
  return { kind: 'text', items: [await readText(file, name)] }
}

/**
 * Problems with files in a few plain lines, each naming its files.
 * @param {FileProblem[]} problems
 * @param {(names: string[]) => string} list
 */
export function problemLines (problems, list) {
  const by = new Map()
  for (const p of problems) {
    if (!by.has(p.kind)) by.set(p.kind, [])
    by.get(p.kind).push(p.file)
  }
  const lines = []
  for (const [kind, names] of by) {
    const many = names.length > 1
    const who = list(names)
    const is = many ? 'are' : 'is'
    const line = {
      unsupported: `${who} ${is} not supported. AI Chat reads pictures, PDFs, text and Office files.`,
      // A HEIC from a phone, a TIFF, a camera's raw file: a picture, but
      // not one the page can open. "Not supported. AI Chat reads pictures"
      // said nothing a person could act on.
      'picture-kind': `${who} ${is} a kind of picture AI Chat cannot open. Save ${many ? 'them' : 'it'} as JPEG or PNG and attach ${many ? 'those' : 'that'}.`,
      'too-big': `${who} ${is} too big to attach. Files can be up to 64 MB, pictures up to 100 megapixels.`,
      empty: `${who} ${is} empty.`,
      folder: `${who} ${is} a folder. Attach the files in it instead.`,
      unreadable: `${who} could not be opened.`,
      locked: `${who} ${is} locked with a password.`,
      'no-text': `${who} ${many ? 'have' : 'has'} no text to read.`,
      'no-text-scan': `${who} ${many ? 'have' : 'has'} no text to read. A model that reads pictures can read ${many ? 'their' : 'its'} pages.`,
      'no-vision': `${who}: this model does not read pictures. Pick one that does in the model menu.`,
      'too-slow': `${who} took too long to read.`,
      full: `${who} did not fit: the message box is full. Send what is there first.`
    }[kind] || `${who} could not be attached.`
    lines.push(line)
  }
  return lines
}
