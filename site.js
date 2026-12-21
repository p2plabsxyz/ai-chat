// A site in an answer: a whole page a model wrote in an ```html block, with
// the CSS and JavaScript files it named beside it. AI Chat shows it under
// the answer (site-card.js) with a preview, Open in new window and Publish,
// in its own chats and in an agent's. PeerSky reads it too: to tell an
// agent how to write one (src/llm/agents/run.js) and to keep the links a
// site was published to. The site is read from the answer each time, so a
// chat kept and opened again shows it as it was. The phone has a copy of
// this file (app/ai/site.mjs there), so a site reads the same on both.
//
// What a model writes is checked as anything from outside: a file's name is
// a plain path inside the site, of a few kinds of text, and a site has a
// size. Every pattern here is bounded, so no answer makes them slow.

import { parseBlocks } from './markdown.js';

export const MAX_SITE_FILES = 20;
export const MAX_SITE_BYTES = 512 * 1024;
const MAX_PATH = 100;

// The files a site may have, by their ending, as a server sends them.
export const SITE_TYPES = Object.freeze({
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml; charset=utf-8',
  txt: 'text/plain; charset=utf-8'
});

// A code block's language as the kind of file it is.
const LANGS = { html: 'html', htm: 'html', xhtml: 'html', css: 'css', js: 'js', javascript: 'js', mjs: 'js', json: 'json', svg: 'svg' };
const KINDS = { html: 'html', htm: 'html', css: 'css', js: 'js', mjs: 'js', json: 'json', svg: 'svg', txt: 'txt' };
const NAME = /(?:[A-Za-z0-9_-][A-Za-z0-9_.-]{0,40}\/){0,3}[A-Za-z0-9_-][A-Za-z0-9_.-]{0,60}\.(?:html?|css|m?js|json|svg|txt)(?![A-Za-z0-9_-])/g;
// "<!-- index.html -->", "/* style.css */" or "// script.js" as a block's first line.
const NAMED_FIRST_LINE = /^\s*(?:<!--|\/\*|\/\/)\s*(?:file(?:name)?:\s*)?([^\s*>]{1,120})\s*(?:-->|\*\/)?\s*$/i;
const WHOLE_PAGE = /<!doctype html|<html[\s>]|<body[\s>]/i;

/** A file's path in a site, or null: plain parts, never "..", a known kind. */
export function sitePath(name) {
  if (typeof name !== 'string') return null;
  const path = name.trim().replace(/^\.\//, '');
  if (!path || path.length > MAX_PATH) return null;
  if (!/^[A-Za-z0-9_-][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*$/.test(path)) return null;
  const dot = path.lastIndexOf('.');
  if (dot < 0 || path.lastIndexOf('/') > dot) return null;
  return Object.hasOwn(SITE_TYPES, path.slice(dot + 1).toLowerCase()) ? path : null;
}

const kindOf = (path) => KINDS[path.slice(path.lastIndexOf('.') + 1).toLowerCase()];

// The code blocks of an answer in order, each with the text just before
// it, where a model names the file ("**style.css**", "### index.html").
function codeBlocks(blocks, out = [], before = { text: '' }) {
  for (const b of blocks) {
    if (b.type === 'code') {
      out.push({ ...b, before: before.text });
      before.text = '';
    } else if (b.type === 'list') {
      for (const item of b.items) codeBlocks(item.children, out, before);
    } else if (b.type === 'quote') {
      codeBlocks(b.children, out, before);
    } else if (typeof b.text === 'string') {
      before.text = b.text.slice(-200);
    }
  }
  return out;
}

// A block's kind and file name, from its language, its first line or the
// words before it. A name must be of the block's kind: "the CSS for
// index.html" names no CSS file.
function fileOf(block) {
  const lang = block.lang.toLowerCase();
  const [langWord, langName] = lang.includes(':') ? lang.split(':', 2) : [lang, ''];
  let kind = LANGS[langWord] || null;
  const named = sitePath(langName) || sitePath(block.lang) || null;
  if (!kind && named) kind = kindOf(named);
  if (!kind && /^\s*<(?:!doctype html|html[\s>])/i.test(block.text)) kind = 'html';
  if (!kind) return null;
  const fits = (name) => (sitePath(name) && kindOf(name) === kind ? sitePath(name) : null);
  let name = named && kindOf(named) === kind ? named : null;
  const first = NAMED_FIRST_LINE.exec(block.text.split('\n', 1)[0].slice(0, 200));
  if (!name && first) name = fits(first[1]);
  if (!name) name = (block.before.match(NAME) || []).map(fits).filter(Boolean).pop() || null;
  return { kind, name, text: block.text };
}

// What a page asks for by a plain name: <link href="style.css"> and
// <script src="app.js">.
const LINK_TAG = /<link\b[^>]{0,500}>/gi;
const SCRIPT_TAG = /<script\b([^>]{0,500})>\s*<\/script\s*>/gi;
function attr(tag, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]{0,300})"|'([^']{0,300})'|([^\\s>]{1,300}))`, 'i').exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3]) : null;
}
function localPath(href) {
  if (typeof href !== 'string' || /^[a-z][a-z0-9+.-]*:|^\/\//i.test(href.trim())) return null;
  return sitePath(href.trim().split(/[?#]/)[0]);
}
function namesIn(html) {
  const css = [];
  const js = [];
  for (const [tag] of html.matchAll(LINK_TAG)) {
    const path = /stylesheet/i.test(attr(tag, 'rel') || '') && localPath(attr(tag, 'href'));
    if (path && kindOf(path) === 'css') css.push(path);
  }
  for (const [, attrs] of html.matchAll(SCRIPT_TAG)) {
    const path = localPath(attr(attrs, 'src'));
    if (path && kindOf(path) === 'js') js.push(path);
  }
  return { css, js };
}

/**
 * The site in an answer, or null: { entry, files: [{ path, text }] }. A site
 * is a whole page (a doctype, <html> or <body>) in an html block; the files
 * it names, written in blocks of their own, go with it. A block with no
 * name that the page asks for by one (<link href="style.css">) is that file.
 * Snippets, half pages and an answer still coming have none.
 */
export function siteOf(answer) {
  if (typeof answer !== 'string' || !answer.includes('<')) return null;
  const blocks = codeBlocks(parseBlocks(answer));
  if (blocks.some(b => b.open)) return null;
  const files = new Map();
  const unnamed = { css: [], js: [] };
  let entry = null;
  for (const block of blocks) {
    const file = fileOf(block);
    // A piece of a page ("change this line") is not a file of the site.
    if (!file || (file.kind === 'html' && !WHOLE_PAGE.test(file.text))) continue;
    if (file.kind === 'html' && !file.name && !files.has('index.html')) file.name = 'index.html';
    // The first of a name is the file: a later block is a piece of it.
    if (file.name && !files.has(file.name)) files.set(file.name, file.text);
    else if (!file.name && unnamed[file.kind]) unnamed[file.kind].push(file.text);
    if (file.kind === 'html' && file.name && (!entry || file.name === 'index.html')) entry = file.name;
  }
  if (!entry) return null;
  // Unnamed CSS and JavaScript fill what the page asks for and nothing gave.
  const asked = namesIn(files.get(entry));
  for (const kind of ['css', 'js']) {
    const missing = asked[kind].filter(path => !files.has(path));
    unnamed[kind].slice(0, missing.length).forEach((text, i) => files.set(missing[i], text));
  }
  const list = [...files].map(([path, text]) => ({ path, text }));
  return cleanSite({ entry, files: list });
}

/**
 * A site as it is kept, served and published, or null when it is not one:
 * at most MAX_SITE_FILES files of known kinds with plain paths, at most
 * MAX_SITE_BYTES together, and its first page among them.
 */
export function cleanSite(site) {
  if (!site || typeof site !== 'object' || !Array.isArray(site.files)) return null;
  if (site.files.length === 0 || site.files.length > MAX_SITE_FILES) return null;
  const seen = new Set();
  const files = [];
  let bytes = 0;
  for (const f of site.files) {
    const path = sitePath(f?.path);
    if (!path || typeof f.text !== 'string' || seen.has(path.toLowerCase())) return null;
    seen.add(path.toLowerCase());
    bytes += new TextEncoder().encode(f.text).length;
    if (bytes > MAX_SITE_BYTES) return null;
    files.push({ path, text: f.text });
  }
  const entry = sitePath(site.entry);
  if (!entry || !files.some(f => f.path === entry) || kindOf(entry) !== 'html') return null;
  return { entry, files };
}

// What the preview may load: nothing from anywhere. The page draws with
// its own text, styles and scripts, and pictures written into it.
export const PREVIEW_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'";

// The preview's sandbox: first the page without its scripts, then, once the
// person clicks Run, with them. A script can send what the page holds to a
// server it names over WebRTC, which no Content-Security-Policy stops, and
// a web page the model read can have written it, so none runs unasked.
export const PREVIEW_SANDBOX = '';
export const RUN_SANDBOX = 'allow-scripts allow-forms';

// A script tag, an attribute such as onclick, or a javascript: address.
const SCRIPTED = /<script\b|\son[a-z]{3,40}\s{0,10}=|javascript:/i;

/**
 * Whether a site has scripts, so its card offers Run. Only the offer: the
 * preview keeps every script still until then.
 */
export function siteHasScripts(site) {
  return site.files.some(f => /\.m?js$/i.test(f.path) || (/\.(?:html?|svg)$/i.test(f.path) && SCRIPTED.test(f.text)));
}

const inline = (text, tag) => text.replace(new RegExp(`</${tag}`, 'gi'), `<\\/${tag}`);

/**
 * The site's first page as one document for a preview: the CSS and
 * JavaScript files it names put inside it, and before anything of it the
 * rule that it loads nothing (PREVIEW_CSP) and the given head (a storage
 * shim). The doctype stays first, so the page draws as it would served.
 */
export function siteDocument(site, { head = '' } = {}) {
  const files = new Map(site.files.map(f => [f.path, f.text]));
  let html = files.get(site.entry) || '';
  html = html.replace(LINK_TAG, (tag) => {
    const path = /stylesheet/i.test(attr(tag, 'rel') || '') && localPath(attr(tag, 'href'));
    return path && files.has(path) && kindOf(path) === 'css' ? `<style>${inline(files.get(path), 'style')}</style>` : tag;
  });
  html = html.replace(SCRIPT_TAG, (tag, attrs) => {
    const path = localPath(attr(attrs, 'src'));
    if (!path || !files.has(path) || kindOf(path) !== 'js') return tag;
    const module = /\stype\s*=\s*["']?module/i.test(attrs) ? ' type="module"' : '';
    return `<script${module}>${inline(files.get(path), 'script')}</script>`;
  });
  const first = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">${head}`;
  const doctype = /^\s*<!doctype[^>]{0,100}>/i.exec(html);
  return doctype ? doctype[0] + first + html.slice(doctype[0].length) : first + html;
}

// What a chat keeps of a message's site: the links it was published to.
const MAX_LINKS = 6;
const LINK = /^(?:hyper|ipfs):\/\/[^\s"<>]{1,400}$/;
export function siteRecord(value) {
  const links = (Array.isArray(value?.links) ? value.links : [])
    .filter(l => typeof l?.url === 'string' && LINK.test(l.url))
    .slice(-MAX_LINKS)
    .map(l => ({ url: l.url, title: typeof l.title === 'string' ? l.title.slice(0, 120) : '' }));
  return links.length ? { links } : null;
}

/** The page's own <title>, offered as the title to publish it with. */
export function sitePageTitle(site) {
  const page = site.files.find(f => f.path === site.entry)?.text || '';
  const m = /<title[^>]{0,100}>([^<]{1,200})<\/title>/i.exec(page);
  return m ? m[1].replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, 80) : '';
}

/** A folder name for a published site, from its title: "daily-suvichar". */
// A title in another script keeps a folder of its own: "site-" and a short
// hash of it, the same for the same title, as a title in English is.
export function siteFolder(title) {
  const text = String(title || '').trim().slice(0, 200);
  const folder = text.normalize('NFKD').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
  if (folder) return folder;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return text ? `site-${(hash >>> 0).toString(16).padStart(8, '0')}` : 'site';
}

/**
 * The folder a site goes to on Hyper: its title's, with the time after it,
 * so a site published again never mixes with the files of an older one,
 * and a link published before still shows what it showed. As PeerSky on
 * the phone names it (app/ai/site.mjs siteUploads).
 */
export function sitePublishFolder(title, now = Date.now()) {
  return `${siteFolder(title)}-${now.toString(36)}`;
}

/**
 * The link to a published site: its folder, which opens index.html, or its
 * first page when a model named it something else, such as todo.html.
 */
export function siteLink(folder, site) {
  return site.entry === 'index.html' ? folder : folder.replace(/\/?$/, '/') + site.entry;
}

// Whether a message asks for a site or a web page to be made, in the
// languages PeerSky speaks on the phone too.
const SITE_WORDS = /\b(?:web\s?sites?|web\s?pages?|landing\s?pages?|home\s?pages?|html\s?(?:pages?|files?)|sites?)\b|sitio web|página web|site web|site internet|webseite|sito web|website|witryn|stron\S* internetow|веб-?сайт|сайт|वेबसाइट|वेब पेज|जालस्थान|ওয়েবসাইট|ওয়েব পেজ|ウェブサイト|ホームページ|网站|網站|网页|웹사이트|موقع|وب‌?سایت|ویب ?سائٹ|trang web|web sitesi|situs web|เว็บไซต์/i;
const MAKE_WORDS = /\b(?:create|make|build|design|code|write|generate|set ?up|develop|crea|cria|crie|haz|faz|faça|fais|fait|crée|erstell|bau|maak|zrób|stwórz|tạo|oluştur|buat)|созда|сдела|створ|зроб|बना|बनव|रचय|বানা|তৈরি|作|做|만들|أنشئ|بساز|بناؤ|بنائ|สร้าง/i;
export function asksForSite(text) {
  const words = typeof text === 'string' ? text.slice(0, 2000) : '';
  return SITE_WORDS.test(words) && MAKE_WORDS.test(words);
}

// How long an answer with a site may be. The 4B's Marathi site took all of
// the usual 2,048 tokens and was cut off before its end.
export const SITE_MAX_TOKENS = 4096;

// What the model is told when a site is asked for. AI Chat shows the site
// under the answer, so the model needs only to write it whole, in one page
// where it can.
export const SITE_RULES = 'When you make a site or web page, AI Chat shows it under your answer with a live preview, a button to open it in its own window and one to publish it to Hyper or IPFS. So never say you cannot make, host or show a site. ' +
  'Write the whole site in one ```html code block: a complete index.html with its CSS in a <style> tag and its JavaScript in a <script> tag. Only when it truly needs more files, give each its own code block with its file name on the line before it, such as style.css or script.js. ' +
  'Load nothing from other sites: no CDN, web fonts or pictures from the web. Use emoji, CSS and inline SVG for pictures. Write every part in full, with no placeholders.';
// And told to an agent, which may write notes: the site shows only in its answer.
export const AGENT_SITE_RULES = `${SITE_RULES} Put the site in your answer itself, not in a note, unless the person asks for a note.`;
