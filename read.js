// Links in a question, read before it is answered. PeerSky reads the page at
// each one on this computer (window._llmBridge.readLinks, which finds the
// links again and checks them), a PDF is read here with AI Chat's own reader
// (files.js), and the answer comes from what they say, with the pages as its
// sources. Nothing here touches the network. Tests run it as it is
// (test/llm/ai-chat-links.test.js).

export const MAX_LINKS = 3

// What reads as a link in a question: an address with a scheme, one that
// starts with www., or a site and a path ("github.com/a/b"). PeerSky's own
// check decides which are read; this only tells whether to ask it.
const ENDINGS = 'com|org|net|io|dev|app|ai|co|xyz|edu|gov|info|me|tv|uk|de|fr|jp|in|ca|au|nl|es|it|ru|br|ch|se|no|news|blog|shop|site|online|tech|wiki|so|sh|gg|eu|us';
const LINK = new RegExp(String.raw`(?<![\p{L}\p{N}@/.-])(?:[a-z][a-z0-9+.-]{1,15}:\/\/[^\s<>"'\x60]+|www\.[^\s<>"'\x60]+|[a-z0-9][a-z0-9-]{0,62}(?:\.[a-z0-9-]{1,63})*\.(?:${ENDINGS})\/[^\s<>"'\x60]*)`, 'giu');

function trimEnd (raw) {
  let s = raw;
  for (;;) {
    const last = s.at(-1);
    if (!last) return s;
    if ('.,;:!?\'"»”’…'.includes(last)) { s = s.slice(0, -1); continue; }
    const open = { ')': '(', ']': '[', '}': '{', '>': '<' }[last];
    if (open && s.split(open).length < s.split(last).length) { s = s.slice(0, -1); continue; }
    return s;
  }
}

/** The links in a message as written, at most MAX_LINKS. */
export function linksOf (text) {
  const out = [];
  for (const m of String(text ?? '').slice(0, 8000).matchAll(LINK)) {
    const raw = trimEnd(m[0]);
    if (!raw || out.includes(raw)) continue;
    out.push(raw);
    if (out.length === MAX_LINKS) break;
  }
  return out;
}

export function hasLinks (text) {
  return linksOf(text).length > 0;
}

/**
 * A link as a person reads it: the site and its path, without www, the
 * scheme or the query, cut to max characters.
 */
export function linkLabel (value, max = 48) {
  const text = String(value ?? '');
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'https://' + text);
  } catch {
    return text.slice(0, max);
  }
  let path = url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '');
  try { path = decodeURIComponent(path); } catch {}
  const site = /^https?:$/.test(url.protocol) ? url.hostname.replace(/^www\./i, '') : `${url.protocol}//${url.hostname}`;
  const label = (site + path).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\p{Cf}]/gu, '');
  return label.length > max ? label.slice(0, max - 1) + '…' : label;
}

/** The line in place of Thinking while the links are read. */
export function readingText (links) {
  const list = Array.isArray(links) ? links : [];
  if (!list.length) return 'Reading the link';
  const first = `Reading ${linkLabel(list[0])}`;
  const more = list.length - 1;
  return more > 0 ? `${first} and ${more} more link${more === 1 ? '' : 's'}` : first;
}

/** Why a link was not read, in a few words. */
export function whyText (why, status = 0) {
  const code = Number.isInteger(status) && status > 0 ? ` (${status})` : '';
  switch (why) {
    case 'not-found': return `the page was not found${code}`;
    case 'refused': return `the site refused to show it${code}`;
    case 'busy': return `the site asked to wait${code}`;
    case 'status': return `the site answered with an error${code}`;
    case 'too-big': return 'it is too big to read';
    case 'not-text': return 'it is not a web page, text or a PDF';
    case 'empty': return 'it has no text to read';
    case 'blocked': return 'AI Chat opens only public web pages, never this computer, the local network, other ports or an address with a login in it';
    case 'redirects': return 'it sent the request on too many times';
    case 'timeout': return 'the site took too long to answer';
    case 'offline': return 'the site could not be reached';
    case 'scheme': return 'AI Chat reads http and https links. Open this one in a tab';
    case 'pdf': return 'the PDF could not be read';
    case 'pdf-locked': return 'the PDF is locked with a password';
    case 'pdf-scan': return 'the PDF has no text, only pictures of its pages';
    default: return 'it could not be read';
  }
}

/**
 * AI Chat's own answer when none of the links could be read: no model is
 * asked, so nothing is made up about a page it never saw.
 */
export function unreadAnswer (unread) {
  const list = (Array.isArray(unread) ? unread : []).slice(0, MAX_LINKS);
  if (!list.length) return "I couldn't read that link.";
  if (list.length === 1) return `I couldn't read ${linkLabel(list[0].url)}: ${whyText(list[0].why, list[0].status)}.`;
  return `I couldn't read these links:\n\n${list.map((u) => `- ${linkLabel(u.url)}: ${whyText(u.why, u.status)}`).join('\n')}`;
}

/** With web search off for good, links are not opened. */
export const NEEDS_WEB = 'Reading links needs web search. Turn on the globe by the message box, then send it again.';

/**
 * Reads the links in a question. readLinks is PeerSky's (the bridge);
 * readPdf(bytes, name) gives a PDF's text, or throws { kind }. Resolves
 * { pages: [{ url, title, text }], unread: [{ url, why, status? }] }, in the
 * order of the links.
 */
export async function readQuestionLinks (question, { readLinks, readPdf }) {
  const read = await readLinks(String(question ?? '').slice(0, 8000));
  const pages = [];
  const unread = [];
  for (const r of Array.isArray(read) ? read.slice(0, MAX_LINKS) : []) {
    const url = typeof r?.url === 'string' ? r.url.slice(0, 2048) : '';
    if (!url) continue;
    if (!r.ok) {
      unread.push({ url, why: typeof r.why === 'string' ? r.why : '', ...(Number.isInteger(r.status) ? { status: r.status } : {}) });
      continue;
    }
    const title = typeof r.title === 'string' ? r.title.slice(0, 300) : '';
    if (r.kind === 'pdf') {
      try {
        const text = await readPdf(r.bytes, title || 'page.pdf');
        if (text && text.trim()) pages.push({ url, title, text });
        else unread.push({ url, why: 'pdf-scan' });
      } catch (err) {
        unread.push({ url, why: err?.kind === 'locked' ? 'pdf-locked' : err?.kind === 'no-text' || err?.kind === 'no-text-scan' ? 'pdf-scan' : err?.kind === 'too-big' ? 'too-big' : 'pdf' });
      }
      continue;
    }
    if (typeof r.text === 'string' && r.text.trim()) pages.push({ url, title, text: r.text });
    else unread.push({ url, why: 'empty' });
  }
  return { pages, unread };
}
