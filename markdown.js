// Markdown for AI Chat's answers: headings, lists, quotes, tables, code with
// a Copy button, bold, italic, strikethrough, links and math.
//
// Everything is built as DOM nodes, and what a model writes goes in as text,
// so no answer can become HTML or run code. Links open only for web, mail and
// P2P addresses and PeerSky's own pages (links.js), in a new tab. Images show as links: an answer never loads
// anything by itself, so it cannot send what is on the page anywhere.
//
// parseBlocks and parseInline are pure, for the tests; renderMarkdown builds
// the nodes with the document it is given.
//
// An answer can carry text a web page shaped, so every pass is linear in the
// answer's length: patterns are anchored and never scan twice, each paragraph
// has a budget for looking ahead for closers, and nesting is bounded.

import { mapsHref, peerskyHref } from './links.js';

const LINK_SCHEMES = /^(https?:|mailto:|hyper:|ipfs:|ipns:)/i;
const PUNCTUATION = /[!-/:-@[-`{-~]/;
const BLANK = /^[ \t]*$/;
// Quotes and lists inside each other, and emphasis, links and math groups
// inside each other, go this deep; deeper is read as text.
const MAX_BLOCK_DEPTH = 12;
const MAX_INLINE_DEPTH = 12;
const MAX_TEX_DEPTH = 40;
const SETEXT = /^ {0,3}=+[ \t]*$/;
const RULE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const QUOTE = /^ {0,3}> ?(.*)$/;
const ITEM = /^( *)([-*+]|\d{1,9}[.)])(?:([ \t]+)(.*))?$/;
const TASK = /^\[([ xX])\][ \t]+/;
const TABLE_RULE = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const MATH_OPEN = /^ {0,3}(\$\$|\\\[)(.*)$/;
// Bare web addresses become links; what ends a sentence stays out of them.
const BARE_URL = /(?:https?:\/\/)[^\s<>"'`]+/iy;
// And PeerSky's own pages, written out ("peersky://p2p/p2pmd/").
const BARE_PEERSKY = /peersky:\/\/[a-z0-9/_-]{0,48}/iy;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–', rarr: '→', larr: '←', times: '×', divide: '÷', deg: '°', plusmn: '±' };

// --- Blocks ---

function expandTabs (line) {
  const m = /^[ \t]+/.exec(line);
  if (!m || !m[0].includes('\t')) return line;
  let width = 0;
  for (const c of m[0]) width = c === '\t' ? width + 4 - (width % 4) : width + 1;
  return ' '.repeat(width) + line.slice(m[0].length);
}

// An opening code fence: { indent, fence, info }, or null. Read by hand: a
// pattern with a lazy middle and trailing blanks is slow on a long line.
function fenceOf (line) {
  let i = 0;
  while (i < 3 && line[i] === ' ') i++;
  const ch = line[i];
  if (ch !== '`' && ch !== '~') return null;
  let n = 0;
  while (line[i + n] === ch) n++;
  if (n < 3) return null;
  const info = line.slice(i + n).trim();
  if (info.includes('`')) return null;
  return { indent: i, fence: ch.repeat(n), info };
}

// "## Title ##": { level, text }, or null.
function headingOf (line) {
  let i = 0;
  while (i < 3 && line[i] === ' ') i++;
  let level = 0;
  while (level < 7 && line[i + level] === '#') level++;
  if (level < 1 || level > 6) return null;
  const after = line[i + level];
  if (after !== undefined && after !== ' ' && after !== '\t') return null;
  let text = line.slice(i + level).trim();
  // A closing run of # goes, when a blank comes before it or it is all.
  let end = text.length;
  while (end > 0 && text[end - 1] === '#') end--;
  if (end === 0) text = '';
  else if (end < text.length && (text[end - 1] === ' ' || text[end - 1] === '\t')) text = text.slice(0, end).trimEnd();
  return { level, text };
}

function indentOf (line) {
  return /^ */.exec(line)[0].length;
}

function dedent (line, n) {
  return line.slice(Math.min(n, indentOf(line)));
}

export function tableCells (line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cell = '';
  let code = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && s[i + 1] === '|') { cell += '|'; i++; continue; }
    if (c === '`') code = !code;
    if (c === '|' && !code) { cells.push(cell.trim()); cell = ''; continue; }
    cell += c;
  }
  cells.push(cell.trim());
  return cells;
}

function isTableStart (lines, i) {
  if (!lines[i].includes('|') || i + 1 >= lines.length || !TABLE_RULE.test(lines[i + 1])) return false;
  if (!lines[i + 1].includes('|') && tableCells(lines[i]).length > 1) return false;
  return tableCells(lines[i]).length === tableCells(lines[i + 1]).length;
}

// A line that starts a block of its own, and so ends a paragraph.
function startsBlock (lines, i) {
  const line = lines[i];
  return !!fenceOf(line) || !!headingOf(line) || RULE.test(line) || QUOTE.test(line) ||
    MATH_OPEN.test(line) || isTableStart(lines, i) || interruptsWithItem(line);
}

// A list item breaks into a paragraph only when it could not be prose: a
// bullet, or a numbered list that starts at 1.
function interruptsWithItem (line) {
  const m = ITEM.exec(line);
  if (!m || indentOf(line) > 3 || m[4] === undefined || m[4] === '') return false;
  return !/\d/.test(m[2]) || parseInt(m[2], 10) === 1;
}

export function parseBlocks (text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map(expandTabs);
  return blocks(lines, 0);
}

function blocks (lines, depth) {
  const out = [];
  let para = null;
  const flush = () => {
    if (para) out.push({ type: 'paragraph', text: para.join('\n') });
    para = null;
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    let m;
    if (BLANK.test(line)) { flush(); i++; continue; }

    const open = fenceOf(line);
    if (open) {
      flush();
      const indent = open.indent;
      const fence = open.fence;
      const close = new RegExp(`^ {0,3}${fence[0] === '`' ? '`' : '~'}{${fence.length},}[ \\t]*$`);
      const body = [];
      let j = i + 1;
      while (j < lines.length && !close.test(lines[j])) body.push(dedent(lines[j], indent)), j++;
      // An answer still coming in has no closing fence yet.
      out.push({ type: 'code', lang: open.info.split(/\s+/)[0].slice(0, 32), text: body.join('\n'), open: j >= lines.length });
      i = j + 1;
      continue;
    }

    if ((m = MATH_OPEN.exec(line))) {
      const end = m[1] === '$$' ? '$$' : '\\]';
      const rest = m[2];
      const same = rest.indexOf(end);
      if (same >= 0) {
        // $$ x $$ on one line, with nothing after it.
        if (BLANK.test(rest.slice(same + end.length))) {
          flush();
          out.push({ type: 'math', text: rest.slice(0, same).trim() });
          i++;
          continue;
        }
      } else {
        flush();
        const body = [rest];
        let j = i + 1;
        let found = false;
        for (; j < lines.length; j++) {
          const at = lines[j].indexOf(end);
          if (at >= 0) { body.push(lines[j].slice(0, at)); found = true; break; }
          body.push(lines[j]);
        }
        out.push({ type: 'math', text: body.join('\n').trim() });
        i = found ? j + 1 : j;
        continue;
      }
    }

    const head = headingOf(line);
    if (head) {
      flush();
      out.push({ type: 'heading', level: head.level, text: head.text });
      i++;
      continue;
    }
    if (para && SETEXT.test(line)) {
      out.push({ type: 'heading', level: 1, text: para.join('\n') });
      para = null;
      i++;
      continue;
    }
    if (RULE.test(line)) { flush(); out.push({ type: 'rule' }); i++; continue; }

    if (depth < MAX_BLOCK_DEPTH && QUOTE.test(line)) {
      flush();
      const inner = [];
      while (i < lines.length && (m = QUOTE.exec(lines[i]))) inner.push(m[1]), i++;
      out.push({ type: 'quote', children: blocks(inner, depth + 1) });
      continue;
    }

    if (isTableStart(lines, i)) {
      flush();
      const head = tableCells(lines[i]);
      const align = tableCells(lines[i + 1]).map((c) => {
        const left = c.startsWith(':');
        const right = c.endsWith(':');
        return left && right ? 'center' : right ? 'right' : left ? 'left' : '';
      });
      const rows = [];
      let j = i + 2;
      while (j < lines.length && !BLANK.test(lines[j]) && lines[j].includes('|') && !startsOther(lines, j)) {
        const cells = tableCells(lines[j]);
        rows.push(head.map((_, k) => cells[k] ?? ''));
        j++;
      }
      out.push({ type: 'table', head, align, rows });
      i = j;
      continue;
    }

    if (depth < MAX_BLOCK_DEPTH && (m = ITEM.exec(line)) && indentOf(line) <= 3 && (!para || interruptsWithItem(line))) {
      flush();
      const list = parseList(lines, i, depth);
      out.push(list.block);
      i = list.next;
      continue;
    }

    if (para && para.length && startsBlock(lines, i)) flush();
    if (!para) para = [];
    para.push(line.replace(/^ {1,3}(?! )/, ''));
    i++;
  }
  flush();
  return out;
}

function startsOther (lines, j) {
  const line = lines[j];
  return !!fenceOf(line) || !!headingOf(line) || QUOTE.test(line);
}

function markerOf (m) {
  return /\d/.test(m[2]) ? m[2].slice(-1) : m[2];
}

function parseList (lines, start, depth) {
  const first = ITEM.exec(lines[start]);
  const ordered = /\d/.test(first[2]);
  const marker = markerOf(first);
  const base = indentOf(lines[start]);
  const items = [];
  let loose = false;
  let i = start;
  while (i < lines.length) {
    const m = ITEM.exec(lines[i]);
    if (!m || indentOf(lines[i]) !== base || /\d/.test(m[2]) !== ordered || markerOf(m) !== marker) break;
    const spaces = m[3] ? m[3].length : 1;
    const contentIndent = base + m[2].length + (spaces > 4 ? 1 : spaces);
    const body = [m[4] ?? ''];
    i++;
    let blank = false;
    while (i < lines.length) {
      const line = lines[i];
      if (BLANK.test(line)) { body.push(''); blank = true; i++; continue; }
      const indent = indentOf(line);
      if (indent >= contentIndent) { body.push(line.slice(contentIndent)); i++; continue; }
      // Models often indent a nested list less than its parent's text.
      if (indent > base && ITEM.test(line)) { body.push(line.slice(indent)); i++; continue; }
      if (blank || ITEM.test(line) || startsBlock(lines, i)) break;
      // A paragraph that goes on without its indent.
      body.push(line.trim());
      i++;
    }
    while (body.length && body[body.length - 1] === '') body.pop();
    if (blank && i < lines.length && ITEM.test(lines[i]) && indentOf(lines[i]) === base) loose = true;
    if (body.includes('')) loose = true;
    let task = null;
    const t = TASK.exec(body[0]);
    if (t) {
      task = t[1] !== ' ';
      body[0] = body[0].slice(t[0].length);
    }
    items.push({ task, children: blocks(body, depth + 1) });
  }
  return { block: { type: 'list', ordered, start: ordered ? parseInt(first[2], 10) : 1, loose, items }, next: i };
}

// --- Inline ---

function decodeEntities (text) {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      // No control characters, surrogates or code points past Unicode.
      if (!(code >= 0x20 && code <= 0x10ffff) || (code >= 0xd800 && code <= 0xdfff) || (code >= 0x7f && code <= 0x9f)) return all;
      return String.fromCodePoint(code);
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, name.toLowerCase()) ? ENTITIES[name.toLowerCase()] : all;
  });
}

// A link, with a maps link opening DuckDuckGo Maps for the same place
// (links.js mapsHref). Its words change only when they name the maps
// service ("... Maps") or are the address itself.
function linkNode (href, children, image = false) {
  const maps = mapsHref(href);
  const node = { type: 'link', href: maps || href, children };
  if (image) node.image = true;
  if (!maps) return node;
  const words = children.length === 1 && children[0].type === 'text' ? children[0].text.trim() : '';
  if (words === href) node.children = [{ type: 'text', text: maps }];
  else if (/^[\p{L}\p{N} .'&-]{0,30}\bmaps?$/iu.test(words)) node.children = [{ type: 'text', text: 'DuckDuckGo Maps' }];
  return node;
}

export function safeHref (href) {
  const url = String(href || '').trim();
  if (/^peersky:/i.test(url)) return peerskyHref(url);
  return LINK_SCHEMES.test(url) && !/[\s<>"]/.test(url) ? url : null;
}

// Every look ahead for a closer (a code span's backticks, a link's bracket,
// emphasis, math) is paid from one budget per paragraph, a few times its
// length. A crafted paragraph full of openers that never close runs out of
// it, and what is left reads as text, so it costs linear time.
function lookahead (src) {
  return { left: 8 * src.length + 65536 };
}

// How many of `ch` in a row from `at`.
function runLength (src, at, ch) {
  let n = 0;
  while (src[at + n] === ch) n++;
  return n;
}

// Where the code span whose run of `n` backticks starts at `at` closes: the
// next run of exactly `n`, or -1. Runs are found one backtick at a time; a
// long needle of backticks is slow to look for.
function codeSpanEnd (src, at, n, budget) {
  if (budget.left <= 0) return -1;
  let i = at + n;
  for (;;) {
    const next = src.indexOf('`', i);
    if (next < 0) {
      budget.left -= src.length - at;
      return -1;
    }
    const len = runLength(src, next, '`');
    if (len === n) {
      budget.left -= next - at;
      return next;
    }
    i = next + len;
  }
}

// The end of a bracketed link text, nested brackets and code included.
function closingBracket (src, open, budget) {
  if (budget.left <= 0) return -1;
  let depth = 0;
  let i = open;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (c === '`') {
      const n = runLength(src, i, '`');
      const end = codeSpanEnd(src, i, n, budget);
      i = end > 0 ? end + n - 1 : i + n - 1;
      continue;
    }
    if (c === '[') depth++;
    else if (c === ']' && --depth === 0) break;
  }
  budget.left -= i - open;
  return i < src.length ? i : -1;
}

// (destination "title") after a link text: [href, end] or null.
function linkTarget (src, at, budget) {
  if (src[at] !== '(' || budget.left <= 0) return null;
  let i = at + 1;
  while (src[i] === ' ' || src[i] === '\t') i++;
  let href = '';
  if (src[i] === '<') {
    const end = src.indexOf('>', i);
    budget.left -= (end < 0 ? src.length : end) - i;
    if (end < 0) return null;
    href = src.slice(i + 1, end);
    i = end + 1;
  } else {
    let depth = 0;
    const start = i;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '\\') { i++; continue; }
      if (c === ' ' || c === '\n' || c === '\t') break;
      if (c === '(') depth++;
      else if (c === ')') { if (depth === 0) break; depth--; }
    }
    budget.left -= i - start;
    href = src.slice(start, i);
  }
  while (src[i] === ' ' || src[i] === '\t') i++;
  if (src[i] === '"' || src[i] === "'") {
    const end = src.indexOf(src[i], i + 1);
    budget.left -= (end < 0 ? src.length : end) - i;
    if (end < 0) return null;
    i = end + 1;
    while (src[i] === ' ' || src[i] === '\t') i++;
  }
  if (src[i] !== ')') return null;
  return [href.replace(/\\([!-/:-@[-`{-~])/g, '$1'), i + 1];
}

// Where an emphasis run that opens at `at` closes, or -1. Code spans are
// skipped, and runs of another length are other emphasis inside it.
function closingRun (src, at, ch, size, budget) {
  if (budget.left <= 0) return -1;
  let i = at;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (c === '`') {
      const n = runLength(src, i, '`');
      const end = codeSpanEnd(src, i, n, budget);
      i = end > 0 ? end + n - 1 : i + n - 1;
      continue;
    }
    if (c !== ch) continue;
    const n = runLength(src, i, ch);
    const before = src[i - 1];
    const after = src[i + n];
    const closes = before !== undefined && !/\s/.test(before) && (ch !== '_' || after === undefined || !/[\p{L}\p{N}]/u.test(after));
    if (closes && (n === size || (size === 1 && n === 3) || (size === 2 && n === 3))) {
      budget.left -= i - at;
      return i;
    }
    i += n - 1;
  }
  budget.left -= i - at;
  return -1;
}

function mathEnd (src, at, budget) {
  if (budget.left <= 0) return -1;
  // $x$: no space just inside either dollar, and no digit right after the
  // closing one, so prices such as $5 and $10 stay text.
  let i = at;
  let end = -1;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (c === '\n' && src[i + 1] === '\n') break;
    if (c === '$') {
      if (!/\s/.test(src[i - 1]) && !/\d/.test(src[i + 1] || '')) end = i;
      break;
    }
  }
  budget.left -= i - at;
  return end;
}

// Where `close` comes next from `at`, or -1, paid from the budget.
function closerAt (src, close, at, budget) {
  if (budget.left <= 0) return -1;
  const end = src.indexOf(close, at);
  budget.left -= (end < 0 ? src.length : end) - at;
  return end;
}

// A bare address as it ends in prose: without the punctuation after it, and
// without closing brackets it did not open.
function trimUrl (url) {
  let end = url.length;
  while (end > 0 && '.,;:!?*_~'.includes(url[end - 1])) end--;
  let opens = 0;
  let closes = 0;
  let squareOpens = 0;
  let squareCloses = 0;
  for (let i = 0; i < end; i++) {
    const c = url[i];
    if (c === '(') opens++;
    else if (c === ')') closes++;
    else if (c === '[') squareOpens++;
    else if (c === ']') squareCloses++;
  }
  while (end > 0) {
    const c = url[end - 1];
    if (c === ')' && opens < closes) closes--;
    else if (c === ']' && squareOpens < squareCloses) squareCloses--;
    else break;
    end--;
  }
  return url.slice(0, end);
}

// depth and budget are for the inline parser's own nesting.
export function parseInline (src, depth = 0, budget = null) {
  src = String(src ?? '');
  if (depth > MAX_INLINE_DEPTH) return src ? [{ type: 'text', text: decodeEntities(src) }] : [];
  budget = budget || lookahead(src);
  const out = [];
  let text = '';
  const pushText = () => {
    if (text) out.push({ type: 'text', text: decodeEntities(text) });
    text = '';
  };
  const push = (node) => { pushText(); out.push(node); };
  let i = 0;
  while (i < src.length) {
    const c = src[i];

    if (c === '\\') {
      const n = src[i + 1];
      if (n === '(' || n === '[') {
        const end = closerAt(src, n === '(' ? '\\)' : '\\]', i + 2, budget);
        if (end > 0) { push({ type: 'math', text: src.slice(i + 2, end).trim(), display: n === '[' }); i = end + 2; continue; }
      }
      if (n === '\n') { push({ type: 'br' }); i += 2; continue; }
      if (n && PUNCTUATION.test(n)) { text += n; i += 2; continue; }
      text += c;
      i++;
      continue;
    }

    if (c === '`') {
      const n = runLength(src, i, '`');
      const end = codeSpanEnd(src, i, n, budget);
      if (end > 0) {
        let code = src.slice(i + n, end).replace(/\n/g, ' ');
        // One space just inside each end goes, when there is more than space.
        if (code.length > 2 && code[0] === ' ' && code[code.length - 1] === ' ' && /[^ ]/.test(code)) code = code.slice(1, -1);
        push({ type: 'code', text: code });
        i = end + n;
        continue;
      }
      text += '`'.repeat(n);
      i += n;
      continue;
    }

    if (c === '$') {
      if (src[i + 1] === '$') {
        const end = closerAt(src, '$$', i + 2, budget);
        if (end > i + 2) { push({ type: 'math', text: src.slice(i + 2, end).trim(), display: true }); i = end + 2; continue; }
      } else if (src[i + 1] && !/[\s$]/.test(src[i + 1]) && !/[\p{L}\p{N}]/u.test(src[i - 1] || '')) {
        const end = mathEnd(src, i + 1, budget);
        if (end > i + 1) { push({ type: 'math', text: src.slice(i + 1, end), display: false }); i = end + 1; continue; }
      }
      text += c;
      i++;
      continue;
    }

    if ((c === '[' || (c === '!' && src[i + 1] === '[')) && !(c === '[' && src[i - 1] === '!')) {
      const open = c === '!' ? i + 1 : i;
      const close = closingBracket(src, open, budget);
      const target = close > 0 ? linkTarget(src, close + 1, budget) : null;
      if (target) {
        const label = src.slice(open + 1, close);
        const href = safeHref(target[0]);
        // Never an image: a picture from an answer would load by itself.
        const children = c === '!' ? [{ type: 'text', text: label.trim() || 'image' }] : parseInline(label, depth + 1, budget);
        if (href) push(linkNode(href, children, c === '!'));
        else { pushText(); for (const child of children) out.push(child); }
        i = target[1];
        continue;
      }
    }

    if (c === '<') {
      const rest = src.slice(i, i + 4096);
      const auto = /^<((?:https?|mailto|hyper|ipfs|ipns|peersky):[^\s<>]*)>/i.exec(rest);
      const href = auto && safeHref(auto[1]);
      if (href) { push(linkNode(href, [{ type: 'text', text: auto[1] }])); i += auto[0].length; continue; }
      const br = /^<br[ \t]*\/?>/i.exec(rest);
      if (br) { push({ type: 'br' }); i += br[0].length; continue; }
    }

    if ((c === 'h' || c === 'H') && !/[\p{L}\p{N}/]/u.test(src[i - 1] || '')) {
      BARE_URL.lastIndex = i;
      const m = BARE_URL.exec(src);
      if (m) {
        const url = trimUrl(m[0]);
        if (safeHref(url)) { push(linkNode(url, [{ type: 'text', text: url }])); i += url.length; continue; }
      }
    }

    if ((c === 'p' || c === 'P') && !/[\p{L}\p{N}/]/u.test(src[i - 1] || '')) {
      BARE_PEERSKY.lastIndex = i;
      const m = BARE_PEERSKY.exec(src);
      const href = m && safeHref(trimUrl(m[0]));
      if (href) { const url = trimUrl(m[0]); push({ type: 'link', href, children: [{ type: 'text', text: url }] }); i += url.length; continue; }
    }

    if (c === '*' || c === '_' || (c === '~' && src[i + 1] === '~')) {
      const n = runLength(src, i, c);
      const after = src[i + n];
      const before = src[i - 1];
      const opens = after !== undefined && !/\s/.test(after) && (c !== '_' || before === undefined || !/[\p{L}\p{N}]/u.test(before));
      if (opens && c === '~' && n === 2) {
        const end = closingRun(src, i + 2, '~', 2, budget);
        if (end > i + 2) { push({ type: 'del', children: parseInline(src.slice(i + 2, end), depth + 1, budget) }); i = end + 2; continue; }
      } else if (opens && c !== '~') {
        const size = Math.min(n, 3);
        const end = closingRun(src, i + size, c, size, budget);
        if (end > i + size) {
          const inner = parseInline(src.slice(i + size, end), depth + 1, budget);
          const node = size === 3
            ? { type: 'strong', children: [{ type: 'em', children: inner }] }
            : { type: size === 2 ? 'strong' : 'em', children: inner };
          // Extra delimiters before the run stay as text.
          if (n > 3) text += c.repeat(n - 3);
          push(node);
          let used = size;
          while (src[end + used] === c && used < n) used++;
          i = end + Math.max(size, Math.min(used, 3));
          continue;
        }
      }
      text += c.repeat(n);
      i += n;
      continue;
    }

    if (c === '\n') { push({ type: 'br' }); i++; continue; }
    text += c;
    i++;
  }
  pushText();
  return out;
}

// --- Math ---
//
// TeX as text with Unicode symbols, sup, sub, fractions and roots: the
// common things models write, readable without a math library.

const TEX_SYMBOLS = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', ast: '∗', star: '⋆', circ: '∘', bullet: '•', oplus: '⊕', otimes: '⊗',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', neq: '≠', ne: '≠', approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', cong: '≅', propto: '∝', ll: '≪', gg: '≫',
  infty: '∞', partial: '∂', nabla: '∇', sum: '∑', prod: '∏', int: '∫', iint: '∬', oint: '∮', coprod: '∐',
  to: '→', rightarrow: '→', leftarrow: '←', gets: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', implies: '⟹', iff: '⟺', mapsto: '↦', uparrow: '↑', downarrow: '↓', longrightarrow: '⟶', longleftarrow: '⟵',
  in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇', cup: '∪', cap: '∩', setminus: '∖', emptyset: '∅', varnothing: '∅',
  forall: '∀', exists: '∃', nexists: '∄', neg: '¬', lnot: '¬', land: '∧', wedge: '∧', lor: '∨', vee: '∨', top: '⊤', bot: '⊥', vdash: '⊢', models: '⊨',
  angle: '∠', perp: '⊥', parallel: '∥', mid: '∣', degree: '°', prime: '′', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', dots: '…',
  hbar: 'ℏ', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ', wp: '℘', therefore: '∴', because: '∵',
  langle: '⟨', rangle: '⟩', lceil: '⌈', rceil: '⌉', lfloor: '⌊', rfloor: '⌋', lvert: '|', rvert: '|', vert: '|', Vert: '‖', lVert: '‖', rVert: '‖', backslash: '\\',
  N: 'ℕ', Z: 'ℤ', Q: 'ℚ', R: 'ℝ', C: 'ℂ'
};
const TEX_NAMES = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'log', 'ln', 'lg', 'exp', 'lim', 'liminf', 'limsup', 'max', 'min', 'sup', 'inf', 'arg', 'det', 'dim', 'gcd', 'deg', 'ker', 'Pr', 'mod', 'bmod']);
const TEX_IGNORED = new Set(['left', 'right', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr', 'biggl', 'biggr', 'displaystyle', 'textstyle', 'scriptstyle', 'limits', 'nolimits', 'middle', 'nonumber', 'notag']);
const TEX_ACCENTS = { vec: '⃗', hat: '̂', widehat: '̂', bar: '̄', overline: '̅', tilde: '̃', widetilde: '̃', dot: '̇', ddot: '̈' };
const TEX_DOUBLE = { mathbb: { N: 'ℕ', Z: 'ℤ', Q: 'ℚ', R: 'ℝ', C: 'ℂ', P: 'ℙ', E: '𝔼' } };

const TEX_NAME = /[a-zA-Z]+/y;

export function parseTex (src) {
  const s = String(src ?? '');
  let i = 0;
  // How deep groups and commands are inside each other, and whether a ]
  // is still to come.
  let depth = 0;
  let noBracket = false;
  const atom = () => {
    if (depth > MAX_TEX_DEPTH) {
      const rest = s.slice(i);
      i = s.length;
      return [{ type: 'text', text: rest }];
    }
    depth++;
    try {
      return atomAt();
    } finally {
      depth--;
    }
  };
  const atomAt = () => {
    while (s[i] === ' ') i++;
    if (s[i] === '{') { i++; return seq('}'); }
    if (s[i] === '\\') return command();
    if (i < s.length) return [{ type: 'text', text: s[i++] }];
    return [];
  };
  const rawGroup = () => {
    while (s[i] === ' ') i++;
    if (s[i] !== '{') return i < s.length ? s[i++] : '';
    let depth = 0;
    const start = i + 1;
    for (; i < s.length; i++) {
      if (s[i] === '\\') { i++; continue; }
      if (s[i] === '{') depth++;
      else if (s[i] === '}' && --depth === 0) break;
    }
    const text = s.slice(start, i);
    i++;
    return text;
  };
  const command = () => {
    i++;
    TEX_NAME.lastIndex = i;
    const m = TEX_NAME.exec(s);
    if (!m) {
      const ch = s[i++] || '';
      if (ch === '\\') return [{ type: 'br' }];
      if (ch === ',' || ch === ':' || ch === ';' || ch === ' ') return [{ type: 'text', text: ' ' }];
      if (ch === '!') return [];
      return [{ type: 'text', text: ch }];
    }
    const name = m[0];
    i += name.length;
    if (TEX_IGNORED.has(name)) {
      if ((name === 'left' || name === 'right' || name === 'middle') && s[i] === '.') i++;
      return [];
    }
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac' || name === 'cfrac') return [{ type: 'frac', num: atom(), den: atom() }];
    if (name === 'binom' || name === 'dbinom') return [{ type: 'text', text: '(' }, { type: 'frac', num: atom(), den: atom(), line: false }, { type: 'text', text: ')' }];
    if (name === 'sqrt') {
      let index = null;
      if (s[i] === '[' && !noBracket) {
        const end = s.indexOf(']', i);
        if (end < 0) noBracket = true;
        else if (end > i) { index = s.slice(i + 1, end); i = end + 1; }
      }
      return [{ type: 'sqrt', index, children: atom() }];
    }
    if (name === 'text' || name === 'textrm' || name === 'textup' || name === 'mbox' || name === 'textnormal') return [{ type: 'upright', children: [{ type: 'text', text: rawGroup().replace(/\\([{}$%&#_])/g, '$1') }] }];
    if (name === 'mathrm' || name === 'operatorname' || name === 'mathsf' || name === 'mathtt') return [{ type: 'upright', children: atom() }];
    if (name === 'textit' || name === 'mathit' || name === 'emph') return [{ type: 'italic', children: atom() }];
    if (name === 'textbf' || name === 'mathbf' || name === 'boldsymbol' || name === 'bm' || name === 'pmb') return [{ type: 'bold', children: atom() }];
    if (name === 'boxed' || name === 'fbox') return [{ type: 'box', children: atom() }];
    if (TEX_DOUBLE[name]) {
      const text = rawGroup();
      return [{ type: 'text', text: [...text].map((ch) => TEX_DOUBLE[name][ch] || ch).join('') }];
    }
    if (name === 'mathcal' || name === 'mathscr' || name === 'mathfrak') return atom();
    if (TEX_ACCENTS[name]) {
      const text = rawGroup();
      const mark = TEX_ACCENTS[name];
      // One mark over one letter; a longer line under overline goes over each.
      const marked = name === 'overline' || text.length === 1 ? [...text].map((ch) => ch + mark).join('') : text + mark;
      return [{ type: 'text', text: marked }];
    }
    if (name === 'begin' || name === 'end') { rawGroup(); return name === 'begin' ? [] : [{ type: 'br' }]; }
    if (name === 'quad') return [{ type: 'text', text: ' ' }];
    if (name === 'qquad') return [{ type: 'text', text: '  ' }];
    if (name === 'not') {
      const next = atom();
      return next.length ? [...next, { type: 'text', text: '̸' }] : [];
    }
    if (TEX_NAMES.has(name)) return [{ type: 'upright', children: [{ type: 'text', text: name }] }, { type: 'text', text: ' ' }];
    if (Object.prototype.hasOwnProperty.call(TEX_SYMBOLS, name)) return [{ type: 'text', text: TEX_SYMBOLS[name] }];
    return [{ type: 'text', text: '\\' + name }];
  };
  const seq = (end) => {
    const out = [];
    depth++;
    while (i < s.length) {
      const c = s[i];
      if (end && c === end) { i++; break; }
      if (c === '{') {
        i++;
        if (depth > MAX_TEX_DEPTH) {
          // Too deep: the braces from here are text, read in one go.
          const n = runLength(s, i - 1, '{');
          out.push({ type: 'text', text: '{'.repeat(n) });
          i += n - 1;
          continue;
        }
        for (const node of seq('}')) out.push(node);
        continue;
      }
      if (c === '}') { i++; continue; }
      if (c === '^' || c === '_') {
        i++;
        const node = { type: c === '^' ? 'sup' : 'sub', children: atom() };
        // Both, as on a sum or an integral: one above the other.
        const prev = out[out.length - 1];
        if ((prev?.type === 'sup' || prev?.type === 'sub') && prev.type !== node.type) {
          out[out.length - 1] = { type: 'subsup', sup: node.type === 'sup' ? node.children : prev.children, sub: node.type === 'sub' ? node.children : prev.children };
        } else out.push(node);
        continue;
      }
      if (c === '\\') { for (const node of command()) out.push(node); continue; }
      if (c === '&') { out.push({ type: 'text', text: ' ' }); i++; continue; }
      if (c === '~') { out.push({ type: 'text', text: ' ' }); i++; continue; }
      // ' and '' after a letter are primes.
      if (c === "'") { out.push({ type: 'text', text: '′' }); i++; continue; }
      out.push({ type: 'text', text: c === '-' ? '\u2212' : c });
      i++;
    }
    depth--;
    return out;
  };
  return merge(seq(null));
}

// Text runs side by side become one.
function merge (nodes) {
  const out = [];
  for (const node of nodes) {
    if (node.children) node.children = merge(node.children);
    for (const key of ['num', 'den', 'sup', 'sub']) if (node[key]) node[key] = merge(node[key]);
    const last = out[out.length - 1];
    if (node.type === 'text' && last?.type === 'text') last.text += node.text;
    else out.push(node);
  }
  return out;
}

// --- Code ---

const CODE_FAMILIES = {
  js: { langs: ['js', 'javascript', 'jsx', 'mjs', 'cjs', 'ts', 'typescript', 'tsx', 'json', 'json5', 'jsonc', 'node'], line: '//', block: true, strings: '\'"`', keywords: 'await break case catch class const continue debugger default delete do else enum export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while with yield async get set as interface type implements private protected public readonly declare namespace abstract keyof never unknown any satisfies' },
  py: { langs: ['py', 'python', 'python3', 'py3', 'ipython'], line: '#', block: false, strings: '\'"', keywords: 'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield self match case' },
  sh: { langs: ['sh', 'bash', 'zsh', 'shell', 'console', 'terminal', 'fish', 'powershell', 'ps1', 'bat', 'cmd'], line: '#', block: false, strings: '\'"', keywords: 'if then else elif fi for while until do done case esac function in return export local readonly unset source alias echo cd sudo set' },
  c: { langs: ['c', 'h', 'cpp', 'c++', 'cc', 'hpp', 'cxx', 'java', 'cs', 'csharp', 'go', 'golang', 'rust', 'rs', 'swift', 'kotlin', 'kt', 'kts', 'scala', 'dart', 'php', 'objc', 'objective-c', 'zig', 'solidity', 'sol'], line: '//', block: true, strings: '\'"`', keywords: 'auto bool break case catch char class const constexpr continue default delete do double else enum explicit extern false final float for friend goto if import include inline int interface long namespace new nullptr null override package private protected public register return short signed sizeof static struct switch template this throw true try typedef typename union unsigned using virtual void volatile while fn let mut impl trait pub use mod match loop where self Self crate async await move ref func var type map chan go defer select range struct val fun when object companion lateinit init guard extension protocol let in is as super extends implements throws instanceof synchronized string String int8 int16 int32 int64 uint8 uint16 uint32 uint64 i8 i16 i32 i64 u8 u16 u32 u64 f32 f64 usize isize byte rune error nil echo function contract mapping address uint256 require emit event modifier' },
  sql: { langs: ['sql', 'mysql', 'postgres', 'postgresql', 'sqlite', 'plsql'], line: '--', block: true, strings: '\'"', keywords: 'select from where insert into values update set delete create table drop alter add column join left right inner outer full cross on group by order having limit offset as and or not null is in between like distinct union all exists case when then else end primary key foreign references index unique default count sum avg min max with returning begin commit rollback view trigger', ignoreCase: true },
  css: { langs: ['css', 'scss', 'sass', 'less'], line: null, block: true, strings: '\'"', keywords: 'important media import keyframes from to root hover focus active before after not nth-child' },
  html: { langs: ['html', 'xml', 'svg', 'xhtml', 'vue', 'svelte'], markup: true },
  yaml: { langs: ['yaml', 'yml', 'toml', 'ini', 'conf', 'dockerfile', 'docker', 'makefile', 'make', 'env'], line: '#', block: false, strings: '\'"', keywords: 'true false null yes no on off FROM RUN CMD COPY ADD ENV EXPOSE WORKDIR ENTRYPOINT ARG USER VOLUME LABEL' }
};
const LANG_FAMILY = new Map();
for (const [family, def] of Object.entries(CODE_FAMILIES)) for (const lang of def.langs) LANG_FAMILY.set(lang, family);

function escapeRe (s) {
  return s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
}

const CODE_RES = new Map();
function codeRe (family) {
  if (CODE_RES.has(family)) return CODE_RES.get(family);
  const def = CODE_FAMILIES[family];
  let re;
  // A comment or string that is not closed runs to the end of the code (a
  // string: of its line), so no opener is looked past twice.
  if (def.markup) {
    re = /(<!--[\s\S]*?(?:-->|$))|("[^"\n]*(?:"|$|(?=\n))|'[^'\n]*(?:'|$|(?=\n)))|(<\/?[A-Za-z][\w:.-]*|\/?>)|([A-Za-z_:][\w:.-]*)/g;
  } else {
    const comments = [def.line ? escapeRe(def.line) + '[^\\n]*' : null, def.block ? '\\/\\*[\\s\\S]*?(?:\\*\\/|$)' : null].filter(Boolean);
    const strings = [...def.strings].map((q) => q === '`' ? '`(?:\\\\[\\s\\S]?|[^`\\\\])*(?:`|$)' : `${q}(?:\\\\[\\s\\S]?|[^${q}\\\\\\n])*(?:${q}|$|(?=\\n))`);
    if (family === 'py') strings.unshift('"""[\\s\\S]*?(?:"""|$)', "'''[\\s\\S]*?(?:'''|$)");
    re = new RegExp(`(${comments.join('|') || '(?!)'})|(${strings.join('|')})|(\\b(?:0x[\\da-fA-F]+|\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b)|([A-Za-z_$@][\\w$-]*)`, 'g');
  }
  const words = new Set((def.keywords || '').split(' ').filter(Boolean).map((w) => def.ignoreCase ? w.toLowerCase() : w));
  const entry = { re, words, ignoreCase: !!def.ignoreCase, markup: !!def.markup };
  CODE_RES.set(family, entry);
  return entry;
}

// [{ kind, text }]: kind is '' for plain text, or com, str, num, kw, tag.
export function highlight (code, lang) {
  const family = LANG_FAMILY.get(String(lang || '').toLowerCase());
  if (!family || code.length > 200000) return [{ kind: '', text: code }];
  const { re, words, ignoreCase, markup } = codeRe(family);
  re.lastIndex = 0;
  const out = [];
  let last = 0;
  let m;
  const add = (kind, text) => {
    if (!text) return;
    const prev = out[out.length - 1];
    if (prev && prev.kind === kind) prev.text += text;
    else out.push({ kind, text });
  };
  while ((m = re.exec(code))) {
    if (m[0] === '') { re.lastIndex++; continue; }
    add('', code.slice(last, m.index));
    if (m[1]) add('com', m[1]);
    else if (m[2]) add('str', m[2]);
    else if (m[3]) add(markup ? 'tag' : 'num', m[3]);
    // In markup, a name is an attribute when = follows it.
    else if (m[4]) add(markup ? (code[m.index + m[4].length] === '=' ? 'attr' : '') : (words.has(ignoreCase ? m[4].toLowerCase() : m[4]) ? 'kw' : ''), m[4]);
    last = m.index + m[0].length;
  }
  add('', code.slice(last));
  return out;
}

// --- DOM ---

function el (doc, tag, cls, children = []) {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  for (const child of children) if (child) node.appendChild(child);
  return node;
}

function textNode (doc, text) {
  return doc.createTextNode(text);
}

function renderTex (doc, nodes) {
  return nodes.map((node) => {
    switch (node.type) {
      case 'text': return textNode(doc, node.text);
      case 'br': return doc.createElement('br');
      case 'sup': return el(doc, 'sup', '', renderTex(doc, node.children));
      case 'sub': return el(doc, 'sub', '', renderTex(doc, node.children));
      case 'subsup': return el(doc, 'span', 'md-subsup', [
        el(doc, 'span', '', renderTex(doc, node.sup)),
        el(doc, 'span', '', renderTex(doc, node.sub))
      ]);
      case 'upright': return el(doc, 'span', 'md-math-upright', renderTex(doc, node.children));
      case 'italic': return el(doc, 'i', '', renderTex(doc, node.children));
      case 'bold': return el(doc, 'b', '', renderTex(doc, node.children));
      case 'box': return el(doc, 'span', 'md-math-box', renderTex(doc, node.children));
      case 'frac': return el(doc, 'span', node.line === false ? 'md-frac md-frac-plain' : 'md-frac', [
        el(doc, 'span', 'md-frac-num', renderTex(doc, node.num)),
        el(doc, 'span', 'md-frac-den', renderTex(doc, node.den))
      ]);
      case 'sqrt': return el(doc, 'span', 'md-sqrt', [
        node.index ? el(doc, 'sup', 'md-sqrt-index', [textNode(doc, node.index)]) : null,
        textNode(doc, '√'),
        el(doc, 'span', 'md-sqrt-body', renderTex(doc, node.children))
      ]);
      default: return null;
    }
  });
}

function renderMath (doc, tex, display) {
  const node = el(doc, display ? 'div' : 'span', display ? 'md-math md-math-block' : 'md-math', renderTex(doc, parseTex(tex)));
  // The source stays at hand, as the tooltip.
  node.title = tex;
  return node;
}

function renderInline (doc, nodes) {
  return nodes.map((node) => {
    switch (node.type) {
      case 'text': return textNode(doc, node.text);
      case 'br': return doc.createElement('br');
      case 'code': return el(doc, 'code', 'md-inline-code', [textNode(doc, node.text)]);
      case 'strong': return el(doc, 'strong', '', renderInline(doc, node.children));
      case 'em': return el(doc, 'em', '', renderInline(doc, node.children));
      case 'del': return el(doc, 'del', '', renderInline(doc, node.children));
      case 'math': return renderMath(doc, node.text, node.display);
      case 'link': {
        const a = el(doc, 'a', node.image ? 'md-image-link' : '', renderInline(doc, node.children));
        a.href = node.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.title = node.href;
        return a;
      }
      default: return null;
    }
  });
}

function renderCode (doc, block, onCopy) {
  const lang = block.lang.replace(/[^\w+#.-]/g, '');
  const copy = el(doc, 'button', 'md-code-copy', [textNode(doc, 'Copy')]);
  copy.type = 'button';
  copy.setAttribute('aria-label', lang ? `Copy ${lang} code` : 'Copy code');
  copy.addEventListener('click', () => {
    if (typeof onCopy === 'function') onCopy(block.text);
    copy.textContent = 'Copied';
    setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
  });
  const code = el(doc, 'code', lang ? `language-${lang}` : '', highlight(block.text, lang).map((part) =>
    part.kind ? el(doc, 'span', `md-tk-${part.kind}`, [textNode(doc, part.text)]) : textNode(doc, part.text)
  ));
  return el(doc, 'div', 'md-code', [
    el(doc, 'div', 'md-code-head', [el(doc, 'span', 'md-code-lang', [textNode(doc, lang || 'code')]), copy]),
    el(doc, 'pre', '', [code])
  ]);
}

function renderBlocks (doc, blocks, onCopy, tight = false) {
  return blocks.map((block) => {
    switch (block.type) {
      case 'paragraph': return el(doc, tight ? 'span' : 'p', tight ? 'md-tight-text' : '', renderInline(doc, parseInline(block.text)));
      case 'heading': return el(doc, `h${block.level}`, '', renderInline(doc, parseInline(block.text)));
      case 'rule': return doc.createElement('hr');
      case 'code': return renderCode(doc, block, onCopy);
      case 'math': return renderMath(doc, block.text, true);
      case 'quote': return el(doc, 'blockquote', '', renderBlocks(doc, block.children, onCopy));
      case 'list': {
        const list = el(doc, block.ordered ? 'ol' : 'ul', block.loose ? '' : 'md-tight', block.items.map((item) => {
          const li = el(doc, 'li', item.task === null ? '' : 'md-task', renderBlocks(doc, item.children, onCopy, !block.loose));
          if (item.task !== null) {
            const box = el(doc, 'span', item.task ? 'md-check done' : 'md-check', [textNode(doc, item.task ? '☑' : '☐')]);
            box.setAttribute('aria-label', item.task ? 'Done' : 'Not done');
            li.insertBefore(box, li.firstChild);
          }
          return li;
        }));
        if (block.ordered && block.start !== 1) list.setAttribute('start', String(block.start));
        return list;
      }
      case 'table': {
        const cell = (tag, text, k) => {
          const node = el(doc, tag, '', renderInline(doc, parseInline(text)));
          if (block.align[k]) node.style.textAlign = block.align[k];
          return node;
        };
        const table = el(doc, 'table', '', [
          el(doc, 'thead', '', [el(doc, 'tr', '', block.head.map((text, k) => cell('th', text, k)))]),
          el(doc, 'tbody', '', block.rows.map((row) => el(doc, 'tr', '', row.map((text, k) => cell('td', text, k)))))
        ]);
        return el(doc, 'div', 'md-table', [table]);
      }
      default: return null;
    }
  });
}

// A DocumentFragment of the answer. onCopy(text) is called by a code
// block's Copy button.
export function renderMarkdown (text, doc = globalThis.document, { onCopy } = {}) {
  const fragment = doc.createDocumentFragment();
  for (const node of renderBlocks(doc, parseBlocks(text), onCopy)) if (node) fragment.appendChild(node);
  return fragment;
}

// Puts a drawn answer (renderMarkdown's fragment) in `root` in place of what
// it shows, keeping the nodes at its start that did not change. An answer
// drawn again as it streams differs only at its end, so the page lays out
// that end, not the whole answer every frame, and text selected further up
// stays selected. Returns how many nodes were kept.
export function patchChildren (root, fragment) {
  const old = [...root.childNodes];
  const next = [...fragment.childNodes];
  let kept = 0;
  while (kept < old.length && kept < next.length && old[kept].isEqualNode(next[kept])) kept++;
  for (let i = old.length - 1; i >= kept; i--) root.removeChild(old[i]);
  for (let i = kept; i < next.length; i++) root.appendChild(next[i]);
  return kept;
}

// A model's thinking, apart from its answer: { thought, answer }. PeerSky's
// own engine sends thinking apart. Another server, or a device on an older
// PeerSky, may send it inside the answer: between <think> and </think> at
// its start, or with no opening tag at all, from a model whose prompt opened
// the block (DeepSeek R1 and its distills). What stands before a </think>
// that nothing opened is thinking once an answer follows it; until then, as
// the answer streams, it is the answer. Such a tag starts its line or ends
// it. A tag inside code is text, and so are tags the answer only names
// ("between <think> and </think>"). An answer still thinking has no answer
// yet. The SDK reads thinking the same way (lib/think.js, splitThinking).
export function splitThink (text) {
  const value = String(text ?? '');
  if (!/<\/?think>/i.test(value)) return { thought: '', answer: value };
  const thoughts = [];
  let answer = '';
  // Inside a block an opening tag began, and what it holds so far.
  let inside = false;
  let block = '';
  // What stood before the last closing tag nothing opened.
  let before = null;
  let found = false;
  // Opening tags the answer only named, not yet closed.
  let named = 0;
  // Inside a fenced code block: the mark that opened it.
  let fence = '';
  const say = (piece) => {
    if (!piece) return;
    if (inside) { block += piece; return; }
    if (before !== null && /\S/.test(piece)) { thoughts.push(before); before = null; }
    answer += piece;
  };
  for (let pos = 0; pos < value.length;) {
    const end = value.indexOf('\n', pos);
    const line = value.slice(pos, end < 0 ? value.length : end + 1);
    pos += line.length;
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (mark && (!fence || (mark[1][0] === fence[0] && mark[1].length >= fence.length))) {
      fence = fence ? '' : mark[1];
      say(line);
      continue;
    }
    if (fence) { say(line); continue; }
    let from = 0;
    // Inside a code span: how many backticks opened it. It ends with its line.
    let span = 0;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '`') {
        let n = 1;
        while (line[i + n] === '`') n++;
        if (!span) span = n;
        else if (span === n) span = 0;
        i += n - 1;
        continue;
      }
      if (span || line[i] !== '<') continue;
      const tag = /^<(\/?)think>/i.exec(line.slice(i, i + 8));
      if (!tag) continue;
      say(line.slice(from, i));
      from = i + tag[0].length;
      i = from - 1;
      if (!tag[1]) {
        // Only at the answer's start: later it is a word of the answer.
        if (!inside && before === null && !/\S/.test(answer)) { inside = true; found = true; answer = ''; }
        else { if (!inside) named++; say(tag[0]); }
      } else if (inside) {
        inside = false;
        thoughts.push(block);
        block = '';
      } else if (named > 0 || (line.slice(0, i + 1 - tag[0].length).trim() && line.slice(from).trim())) {
        // The other half of a tag the answer named, or one in mid-line.
        if (named > 0) named--;
        say(tag[0]);
      } else {
        found = true;
        if (/\S/.test(answer)) {
          if (before !== null) thoughts.push(before);
          before = answer;
        }
        answer = '';
      }
    }
    say(line.slice(from));
  }
  if (!found) return { thought: '', answer: value };
  if (inside) thoughts.push(block);
  // Nothing came after the closing tag: what stood before it is the answer.
  if (before !== null) {
    if (/\S/.test(answer)) thoughts.push(before);
    else answer = before;
  }
  return { thought: thoughts.map(part => part.trim()).filter(Boolean).join('\n'), answer: answer.replace(/^\s+/, '') };
}

// --- While an answer streams ---

// The end of an answer that is still coming can hold a marker whose closer
// has not come yet: "**bo", "[a link](https://exa", a lone "`". Drawn as
// they are, these show as typed until the rest comes. liveMarkdown gives
// the text to draw meanwhile: emphasis and code are closed for now, a link
// shows its text, a citation that is not finished and a half-typed marker
// at the very end are left out. Only the last paragraph is looked at, so it
// costs little per frame. The finished answer is drawn as it is.
const LIVE_TAIL = 8000;
// "~~gone" and "`code" are words already, not a fence's start.
const LONE_MARKER = /^ {0,3}(?:#{1,6}|[-*+_=]{1,3}|\d{1,9}[.)]?|>|`{1,2}|`{3}[\w-]*|~{1,2}|~{3}[\w-]*|\|)?[ \t]*$/;
const FENCE_LINE = /^ {0,3}(?:`{3,}|~{3,})/;

function isWordChar(ch) {
  return !!ch && /[\p{L}\p{N}]/u.test(ch);
}

// Closes what is open at the end of one paragraph.
function closeTail(text) {
  let s = text;
  // A link or citation not finished: "[1", "[text", "[text](https://exa".
  const open = s.lastIndexOf('[');
  if (open >= 0 && s[open - 1] !== '\\') {
    const rest = s.slice(open + 1);
    const close = rest.indexOf(']');
    if (close < 0) {
      // A citation on its way shows when it is whole; other text shows as text.
      s = /^[\d,; \t]*$/.test(rest) ? s.slice(0, open) : s.slice(0, open) + rest;
      if (s[open - 1] === '!') s = s.slice(0, open - 1) + s.slice(open);
    } else if (rest[close + 1] === '(' && !rest.slice(close + 2).includes(')')) {
      const label = rest.slice(0, close);
      s = s.slice(0, s[open - 1] === '!' ? open - 1 : open) + label;
    }
  }
  // Code spans and emphasis, outside code.
  const stack = [];
  let i = 0;
  let codeRun = 0;
  let codeAt = -1;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\') { i += 2; continue; }
    if (ch === '`') {
      let n = 1;
      while (s[i + n] === '`') n++;
      if (!codeRun) { codeRun = n; codeAt = i; } else if (n === codeRun) { codeRun = 0; codeAt = -1; }
      i += n;
      continue;
    }
    if (codeRun || (ch !== '*' && ch !== '_' && ch !== '~')) { i++; continue; }
    let n = 1;
    while (s[i + n] === ch) n++;
    const before = s[i - 1];
    const after = s[i + n];
    const atEnd = i + n >= s.length;
    if (ch === '~' && n !== 2) { i += n; continue; }
    let canOpen = !!after && !/\s/.test(after);
    let canClose = !!before && !/\s/.test(before);
    if (ch === '_') {
      canOpen = canOpen && !isWordChar(before);
      canClose = canClose && !isWordChar(after);
    }
    const top = stack[stack.length - 1];
    // A run at the very end that cannot close opens what has not come yet.
    if (atEnd && !(canClose && top && top.ch === ch)) { s = s.slice(0, i); break; }
    if (canClose && top && top.ch === ch) {
      stack.pop();
      // "**bold*" while the second star is on its way: closed in full.
      if (atEnd && n !== top.n) { s = s.slice(0, i) + top.run; break; }
    } else if (canOpen) {
      stack.push({ ch, n, at: i, run: s.slice(i, i + n) });
    }
    i += n;
  }
  // An opener with nothing after it yet is left out; the others are closed.
  if (codeRun) {
    s = s.slice(codeAt + codeRun).trim() ? s.replace(/\s+$/, '') + '`'.repeat(codeRun) : s.slice(0, codeAt);
  }
  // Deeper than the renderer draws: left as it is.
  if (stack.length > MAX_INLINE_DEPTH) return s;
  while (stack.length && !s.slice(stack[stack.length - 1].at + stack[stack.length - 1].n).trim()) s = s.slice(0, stack.pop().at);
  return stack.length ? s.replace(/\s+$/, '') + stack.reverse().map((o) => o.run).join('') : s;
}

export function liveMarkdown(text) {
  const s = String(text ?? '');
  if (!s) return s;
  // Inside a code fence that is still open everything is code.
  let fences = 0;
  for (const line of s.split('\n')) if (FENCE_LINE.test(line)) fences++;
  if (fences % 2 === 1) return s;
  const blank = s.lastIndexOf('\n\n');
  const from = Math.max(blank < 0 ? 0 : blank + 2, s.length - LIVE_TAIL);
  let head = s.slice(0, from);
  let tail = s.slice(from);
  // A last line that is only the start of a marker ("#", "-", "1.", "``")
  // would draw as that marker, or turn the line above into a heading.
  const nl = tail.lastIndexOf('\n');
  const last = tail.slice(nl + 1);
  if (LONE_MARKER.test(last) && last.trim()) tail = tail.slice(0, nl + 1);
  if (!tail.trim()) return (head + tail).replace(/\s+$/, '');
  return head + closeTail(tail);
}
