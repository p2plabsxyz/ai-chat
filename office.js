// The text in Word, Excel and PowerPoint files and their OpenDocument kin
// (docx, xlsx, pptx, odt, ods, odp), for a model to read. They are ZIP files
// of XML: zip.js unpacks the parts with text, and a small reader here walks
// their tags. Nothing in them runs, and no entity is expanded but the five
// XML has and numbered characters, so a file cannot grow as it is read.
// The reader is one pass with indexOf and no backtracking pattern, so a
// crafted part costs one read of it, however it is built.

import { openZip, ZipError } from './zip.js'

export const OFFICE_KINDS = new Set(['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'])
// Text kept of one file while it is read. AI Chat keeps less (MAX_FILE_TEXT
// in attachments.js); this bounds the work on a part made to grow.
export const MAX_OUT = 2 * 1000 * 1000
// A tag's attributes are read up to this many characters: the ones read
// here are short, and a crafted tag can be megabytes long.
const MAX_ATTRS = 16 * 1024
// Cells a spreadsheet row keeps, from its first column.
const MAX_COLUMNS = 1024

export class OfficeError extends Error {
  constructor (message, code = 'ERR_OFFICE') {
    super(message)
    this.name = 'OfficeError'
    this.code = code
  }
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const ENTITY = /&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{1,31});/g

function decodeEntities (text) {
  if (!text.includes('&')) return text
  return text.replace(ENTITY, (all, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ''
    }
    return NAMED[name] ?? all
  })
}

// A tag's name, read where the tag starts.
const NAME = /[A-Za-z_][\w.:-]*/y

function noop () {}

// Where a tag ends: the first > outside a quoted value, or -1 when the
// input ends first.
function tagEnd (src, from) {
  let quote = 0
  for (let i = from; i < src.length; i++) {
    const c = src.charCodeAt(i)
    if (quote) {
      if (c === quote) quote = 0
    } else if (c === 34 || c === 39) {
      quote = c
    } else if (c === 62) {
      return i
    }
  }
  return -1
}

/**
 * Walks XML: `open(name, attrs)`, `close(name)` and `text(string)` for each
 * part, in order. A tag that opens and closes at once calls both. A comment,
 * section or tag that never ends ends the input.
 */
export function walkXml (xml, { open = noop, close = noop, text = noop } = {}) {
  const src = String(xml)
  let i = 0
  while (i < src.length) {
    const lt = src.indexOf('<', i)
    if (lt === -1) {
      text(decodeEntities(src.slice(i)))
      return
    }
    if (lt > i) text(decodeEntities(src.slice(i, lt)))
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4)
      if (end === -1) return
      i = end + 3
      continue
    }
    if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt + 9)
      text(src.slice(lt + 9, end === -1 ? src.length : end))
      if (end === -1) return
      i = end + 3
      continue
    }
    // Declarations and processing instructions say nothing to read.
    if (src[lt + 1] === '?' || src[lt + 1] === '!') {
      const end = src.indexOf(src[lt + 1] === '?' ? '?>' : '>', lt + 2)
      if (end === -1) return
      i = end + (src[lt + 1] === '?' ? 2 : 1)
      continue
    }
    const closing = src[lt + 1] === '/'
    NAME.lastIndex = lt + (closing ? 2 : 1)
    const name = NAME.exec(src)?.[0]
    if (!name) {
      text('<')
      i = lt + 1
      continue
    }
    const from = NAME.lastIndex
    const end = tagEnd(src, from)
    if (end === -1) return
    if (closing) {
      close(name)
    } else {
      const empty = src[end - 1] === '/'
      open(name, src.slice(from, Math.min(empty ? end - 1 : end, from + MAX_ATTRS)))
      if (empty) close(name)
    }
    i = end + 1
  }
}

function isSpace (c) {
  return c === ' ' || c === '\t' || c === '\n' || c === '\r'
}

// One attribute's value in a tag's attribute text, or null.
export function attr (attrs, name) {
  const s = String(attrs).slice(0, MAX_ATTRS)
  let i = 0
  while (i < s.length) {
    while (i < s.length && isSpace(s[i])) i++
    const start = i
    while (i < s.length && !isSpace(s[i]) && s[i] !== '=') i++
    const key = s.slice(start, i)
    while (i < s.length && isSpace(s[i])) i++
    if (s[i] !== '=') {
      // A name with no value; something odd is stepped over.
      if (i === start) i++
      continue
    }
    i++
    while (i < s.length && isSpace(s[i])) i++
    let value
    if (s[i] === '"' || s[i] === "'") {
      const end = s.indexOf(s[i], i + 1)
      if (end === -1) return null
      value = s.slice(i + 1, end)
      i = end + 1
    } else {
      const from = i
      while (i < s.length && !isSpace(s[i])) i++
      value = s.slice(from, i)
    }
    if (key === name) return decodeEntities(value)
  }
  return null
}

// Lines without trailing blanks, and at most one empty line in a row.
function tidy (text) {
  return text.split('\n').map((line) => line.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

function utf8 (bytes) {
  return new TextDecoder('utf-8').decode(bytes)
}

// A part's text, or '' when the file has no such part.
async function part (zip, name) {
  const bytes = await zip.read(name)
  return bytes ? utf8(bytes) : ''
}

// Relationship ids to the parts they name, relative to `base`.
async function relations (zip, name, base) {
  const map = new Map()
  walkXml(await part(zip, name), {
    open (tag, attrs) {
      if (!tag.endsWith('Relationship')) return
      const id = attr(attrs, 'Id')
      const target = attr(attrs, 'Target')
      if (id && target) map.set(id, target.startsWith('/') ? target.slice(1) : base + target)
    }
  })
  return map
}

function byNumber (names, re) {
  return names.filter((n) => re.test(n)).sort((a, b) => Number(re.exec(a)[1]) - Number(re.exec(b)[1]))
}

// Text gathered piece by piece, up to MAX_OUT characters. drop takes back
// trailing pieces that are exactly `piece`, a tab or a line break.
function collector () {
  const parts = []
  let size = 0
  return {
    add (s) {
      if (!s || size >= MAX_OUT) return
      const piece = s.length > MAX_OUT - size ? s.slice(0, MAX_OUT - size) : s
      parts.push(piece)
      size += piece.length
    },
    drop (piece) {
      while (parts.length && parts[parts.length - 1] === piece) size -= parts.pop().length
    },
    text: () => parts.join('')
  }
}

// Word: paragraphs, tabs and line breaks; table cells apart by tabs.
export function docxText (xml) {
  const out = collector()
  let inText = 0
  walkXml(xml, {
    open (tag) {
      if (tag === 'w:t') inText++
      else if (tag === 'w:tab' || tag === 'w:ptab') out.add('\t')
      else if (tag === 'w:br' || tag === 'w:cr') out.add('\n')
    },
    close (tag) {
      if (tag === 'w:t') inText--
      else if (tag === 'w:p') out.add('\n')
      else if (tag === 'w:tc') out.add('\t')
      else if (tag === 'w:tr') out.add('\n')
    },
    text (t) { if (inText > 0) out.add(t) }
  })
  return tidy(out.text())
}

// A text run inside the tags PowerPoint uses: a:t, with a:p and a:br.
export function drawingText (xml) {
  const out = collector()
  let inText = 0
  walkXml(xml, {
    open (tag) {
      if (tag === 'a:t') inText++
      else if (tag === 'a:br') out.add('\n')
      else if (tag === 'a:tab') out.add('\t')
    },
    close (tag) {
      if (tag === 'a:t') inText--
      else if (tag === 'a:p') out.add('\n')
      else if (tag === 'a:tc') out.add('\t')
      else if (tag === 'a:tr') out.add('\n')
    },
    text (t) { if (inText > 0) out.add(t) }
  })
  return tidy(out.text())
}

// Excel's shared strings, in order: rich text runs joined, sounds left out.
export function sharedStrings (xml) {
  const list = []
  let size = 0
  let current = null
  let inText = 0
  let skip = 0
  walkXml(xml, {
    open (tag) {
      if (tag === 'si') current = ''
      else if (tag === 't') inText++
      else if (tag === 'rPh') skip++
    },
    close (tag) {
      if (tag === 'si') {
        list.push(current || '')
        current = null
      } else if (tag === 't') {
        inText--
      } else if (tag === 'rPh') {
        skip--
      }
    },
    text (t) {
      if (current === null || inText <= 0 || skip !== 0 || size >= MAX_OUT) return
      const piece = t.slice(0, MAX_OUT - size)
      current += piece
      size += piece.length
    }
  })
  return list
}

// "B3" is column 2. Columns past a sheet's edge are cut.
function columnOf (ref) {
  const m = /^([A-Z]{1,3})/.exec(ref || '')
  if (!m) return -1
  let n = 0
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64)
  return Math.min(n - 1, 16383)
}

// One sheet as rows of tab-separated cells, the first MAX_COLUMNS of each.
export function sheetText (xml, strings = []) {
  const rows = []
  let size = 0
  let row = null
  let cell = null
  let inValue = 0
  let inText = 0
  walkXml(xml, {
    open (tag, attrs) {
      if (tag === 'row') row = []
      else if (tag === 'c' && row) cell = { col: columnOf(attr(attrs, 'r')), type: attr(attrs, 't') || 'n', value: '' }
      else if (tag === 'v') inValue++
      else if (tag === 't') inText++
    },
    close (tag) {
      if (tag === 'v') {
        inValue--
      } else if (tag === 't') {
        inText--
      } else if (tag === 'c' && cell && row) {
        let value = cell.value
        if (cell.type === 's') value = strings[Number(value)] ?? ''
        else if (cell.type === 'b') value = value === '1' ? 'TRUE' : 'FALSE'
        const col = cell.col >= 0 ? cell.col : row.length
        // Cells far to the right of the last one are padded only so far.
        if (col < MAX_COLUMNS && col - row.length < 256) {
          while (row.length < col) row.push('')
          row[col] = value.replace(/[\t\n\r]+/g, ' ')
        }
        cell = null
      } else if (tag === 'row' && row) {
        if (size < MAX_OUT && row.some(Boolean)) {
          const line = row.join('\t')
          rows.push(line)
          size += line.length + 1
        }
        row = null
      }
    },
    text (t) {
      if (cell && (inValue > 0 || inText > 0) && cell.value.length < MAX_OUT) cell.value += t.slice(0, MAX_OUT - cell.value.length)
    }
  })
  return rows.join('\n')
}

// OpenDocument: paragraphs and headings, tabs, breaks and runs of spaces.
// Sheets come as rows of cells, slides one after another. Notes and
// comments are left out.
const ODF_SKIP = new Set(['office:annotation', 'text:note-citation', 'presentation:notes'])

export function odfText (xml) {
  const out = collector()
  let inBody = 0
  let inPara = 0
  let skip = 0
  let slide = 0
  walkXml(xml, {
    open (tag, attrs) {
      if (tag === 'office:body') inBody++
      else if (ODF_SKIP.has(tag)) skip++
      else if (tag === 'text:p' || tag === 'text:h') inPara++
      else if (!skip) {
        if (tag === 'text:tab') out.add('\t')
        else if (tag === 'text:line-break') out.add('\n')
        else if (tag === 'text:s') out.add(' '.repeat(Math.min(Number(attr(attrs, 'text:c')) || 1, 64)))
        else if (tag === 'table:table') out.add(`\nSheet: ${attr(attrs, 'table:name') || ''}\n`)
        else if (tag === 'draw:page') out.add(`\nSlide ${++slide}:\n`)
      }
    },
    close (tag) {
      if (tag === 'office:body') {
        inBody--
      } else if (ODF_SKIP.has(tag)) {
        skip--
      } else if (tag === 'text:p' || tag === 'text:h') {
        inPara--
        if (!skip) out.add('\n')
      } else if (tag === 'table:table-cell' || tag === 'table:covered-table-cell') {
        out.drop('\n')
        out.add('\t')
      } else if (tag === 'table:table-row') {
        out.drop('\t')
        out.add('\n')
      }
    },
    text (t) { if (inBody > 0 && inPara > 0 && skip === 0) out.add(t) }
  })
  return tidy(out.text().split('\n').filter((line, i, all) => line.trim() || all[i - 1]?.trim()).join('\n'))
}

async function readDocx (zip) {
  if (!zip.names.includes('word/document.xml')) throw new OfficeError('Not a Word file')
  return docxText(await part(zip, 'word/document.xml'))
}

async function readXlsx (zip) {
  if (!zip.names.includes('xl/workbook.xml')) throw new OfficeError('Not an Excel file')
  const strings = sharedStrings(await part(zip, 'xl/sharedStrings.xml'))
  const rels = await relations(zip, 'xl/_rels/workbook.xml.rels', 'xl/')
  const sheets = []
  walkXml(await part(zip, 'xl/workbook.xml'), {
    open (tag, attrs) {
      if (tag !== 'sheet') return
      const target = rels.get(attr(attrs, 'r:id'))
      if (target) sheets.push({ name: attr(attrs, 'name') || '', path: target })
    }
  })
  // A workbook that does not list its sheets: in the order of their files.
  if (!sheets.length) {
    for (const path of byNumber(zip.names, /^xl\/worksheets\/sheet(\d+)\.xml$/)) sheets.push({ name: '', path })
  }
  const out = []
  for (const sheet of sheets) {
    const text = sheetText(await part(zip, sheet.path), strings)
    if (text) out.push(`Sheet: ${sheet.name}\n${text}`)
  }
  return out.join('\n\n')
}

async function readPptx (zip) {
  if (!zip.names.includes('ppt/presentation.xml')) throw new OfficeError('Not a PowerPoint file')
  const rels = await relations(zip, 'ppt/_rels/presentation.xml.rels', 'ppt/')
  const slides = []
  walkXml(await part(zip, 'ppt/presentation.xml'), {
    open (tag, attrs) {
      if (tag !== 'p:sldId') return
      const target = rels.get(attr(attrs, 'r:id'))
      if (target) slides.push(target)
    }
  })
  const paths = slides.length ? slides : byNumber(zip.names, /^ppt\/slides\/slide(\d+)\.xml$/)
  const texts = []
  for (const [i, path] of paths.entries()) {
    const text = drawingText(await part(zip, path))
    texts.push(`Slide ${i + 1}:${text ? '\n' + text : ''}`)
  }
  return texts.join('\n\n')
}

async function readOdf (zip, kind) {
  const mime = (await part(zip, 'mimetype')).trim()
  const want = { odt: 'text', ods: 'spreadsheet', odp: 'presentation' }[kind]
  if (!mime.startsWith('application/vnd.oasis.opendocument.' + want)) throw new OfficeError('Not an OpenDocument file')
  // A file saved with a password keeps its parts encrypted.
  if (/encryption-data/.test(await part(zip, 'META-INF/manifest.xml'))) throw new OfficeError('The file is locked with a password', 'ERR_OFFICE_LOCKED')
  const xml = await part(zip, 'content.xml')
  if (!xml.trimStart().startsWith('<')) throw new OfficeError('Not an OpenDocument file')
  return odfText(xml)
}

/**
 * The text of an Office file.
 * @param {Uint8Array} bytes
 * @param {string} kind Its extension: docx, xlsx, pptx, odt, ods or odp.
 * @returns {Promise<string>}
 */
export async function officeText (bytes, kind) {
  if (!OFFICE_KINDS.has(kind)) throw new OfficeError('Not an Office file')
  let zip
  try {
    zip = openZip(bytes)
    if (kind === 'docx') return await readDocx(zip)
    if (kind === 'xlsx') return await readXlsx(zip)
    if (kind === 'pptx') return await readPptx(zip)
    return await readOdf(zip, kind)
  } catch (err) {
    if (err instanceof OfficeError) throw err
    if (err instanceof ZipError) throw new OfficeError(err.message, err.code === 'ERR_ZIP_LOCKED' ? 'ERR_OFFICE_LOCKED' : err.code === 'ERR_ZIP_SIZE' ? 'ERR_OFFICE_SIZE' : 'ERR_OFFICE')
    throw new OfficeError('The file could not be read')
  }
}
