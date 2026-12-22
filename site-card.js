// The card under an answer that holds a site (site.js): a live preview, Open
// in new window, and Publish to Hyper, with a title as PeerPad asks for
// one, or to IPFS. The links it was published to stay with the chat.
//
// The preview is PeerPad's kind: a frame sandboxed without allow-same-origin,
// so the site has an origin of its own, no PeerSky APIs and no way to the
// chat, its memory or its files. It loads nothing from anywhere
// (PREVIEW_CSP), and PeerSky keeps it from going anywhere
// (src/llm/site-server.js guardPreviews). Its scripts run only once the
// person clicks Run (PREVIEW_SANDBOX): over WebRTC a script reaches any
// server it names, which no rule on loading stops. Until then it has no
// <link> either, as the browser looks a dns-prefetch name up all the same
// (inertLinks). Open in new window serves the site on this computer only,
// and nothing is published without a click.

import { PREVIEW_CSP, PREVIEW_SANDBOX, RUN_SANDBOX, SITE_TYPES, siteDocument, siteFolder, siteHasScripts, siteLink, siteOf, sitePageTitle, sitePublishFolder, siteRecord } from './site.js';
import { STORAGE_SHIM, inertLinks, publish } from '../peerpad/share.js';
import { copyText } from './msg-actions.js';

// The drive AI Chat's sites go to on Hyper, each in a folder named by its title.
export const SITE_DRIVE = 'ai-chat-sites';
const PROTOCOL_KEY = 'peersky:ai-chat:site-protocol';

function savedProtocol() {
  try { return localStorage.getItem(PROTOCOL_KEY) === 'ipfs' ? 'ipfs' : 'hyper'; } catch { return 'hyper'; }
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, className = 'msg-media-btn') {
  const b = el('button', className, text);
  b.type = 'button';
  return b;
}

/**
 * Shows the card for the site in `answer` under msgEl's bubble, or takes it
 * away when the answer holds none. `saved` is what the chat kept of it
 * (siteRecord). onSaved runs when a publish adds a link, to keep the chat.
 * AI Chat's own chats and agent chats show the same card.
 */
export function showSite(msgEl, answer, saved = null, {
  onSaved = () => {},
  copy = copyText,
  // Open in new window: PeerSky serves it on this computer (src/llm/site-server.js).
  openSite = typeof window._llmBridge?.openSite === 'function' ? (site) => window._llmBridge.openSite(site) : null
} = {}) {
  const site = siteOf(answer);
  msgEl.querySelector('.msg-site')?.remove();
  msgEl._site = site ? siteRecord(saved) : null;
  if (!site) return;

  const card = el('div', 'msg-site');
  const name = site.files.length === 1 ? 'Site' : `Site, ${site.files.length} files`;
  const bar = el('div', 'site-bar');
  const label = el('span', 'site-name', name);
  const actions = el('span', 'site-actions');
  const runBtn = siteHasScripts(site) ? button('Run') : null;
  const openBtn = button('Open in new window');
  const publishBtn = button('Publish');
  if (runBtn) {
    runBtn.title = 'Run the site\'s scripts in this preview';
    actions.append(runBtn);
  }
  if (openSite) actions.append(openBtn);
  actions.append(publishBtn);
  bar.append(label, actions);

  const frameBox = el('div', 'site-frame');
  const frame = document.createElement('iframe');
  frame.className = 'site-preview';
  frame.title = 'Preview of the site';
  frame.setAttribute('sandbox', PREVIEW_SANDBOX);
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('csp', PREVIEW_CSP);
  const page = siteDocument(site, { head: `<script>${STORAGE_SHIM}</script>` });
  frame.srcdoc = inertLinks(page);
  frameBox.append(frame);
  // The same page again, now with its scripts.
  runBtn?.addEventListener('click', () => {
    frame.setAttribute('sandbox', RUN_SANDBOX);
    frame.srcdoc = page;
    runBtn.remove();
  });

  const form = el('form', 'site-publish');
  form.hidden = true;
  const protocol = el('select', 'site-protocol');
  protocol.setAttribute('aria-label', 'Publish with');
  for (const [value, text] of [['hyper', 'Hyper'], ['ipfs', 'IPFS']]) {
    const option = el('option', '', text);
    option.value = value;
    protocol.append(option);
  }
  protocol.value = savedProtocol();
  const title = el('input', 'site-title');
  title.type = 'text';
  title.maxLength = 80;
  title.placeholder = 'Title';
  title.setAttribute('aria-label', 'Title');
  const send = el('button', 'msg-media-btn site-send', 'Publish');
  send.type = 'submit';
  const cancel = button('Cancel');
  form.append(protocol, title, send, cancel, el('span', 'site-note', 'Anyone with the link can open it.'));

  const status = el('div', 'site-status');
  status.setAttribute('aria-live', 'polite');
  const links = el('ul', 'site-links');
  card.append(bar, frameBox, form, status, links);
  msgEl.querySelector('.msg-bubble').after(card);

  const say = (text, kind = '') => {
    status.textContent = text;
    status.className = 'site-status' + (kind ? ' ' + kind : '');
  };
  const showTitle = () => {
    title.hidden = protocol.value !== 'hyper';
    title.required = protocol.value === 'hyper';
  };

  const drawLinks = () => {
    links.textContent = '';
    for (const link of msgEl._site?.links || []) {
      const li = el('li');
      const a = el('a', 'site-link', link.url);
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      const copyBtn = button('Copy', 'msg-inline-btn site-copy');
      copyBtn.addEventListener('click', () => {
        copy(link.url);
        copyBtn.textContent = 'Copied';
        setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1500);
      });
      li.append(...(link.title ? [el('span', 'site-link-title', link.title + ': ')] : []), a, copyBtn);
      links.append(li);
    }
  };
  drawLinks();

  openBtn.addEventListener('click', async () => {
    openBtn.disabled = true;
    try {
      const { url } = await openSite(site);
      say('');
      const line = el('span', '', 'Open on this computer at ');
      const a = el('a', 'site-link', url);
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      status.append(line, a);
    } catch (err) {
      say(errorLine(err), 'error');
    } finally {
      openBtn.disabled = false;
    }
  });

  publishBtn.addEventListener('click', () => {
    form.hidden = !form.hidden;
    if (form.hidden) return;
    if (!title.value) title.value = sitePageTitle(site);
    showTitle();
    (protocol.value === 'hyper' ? title : send).focus();
  });
  protocol.addEventListener('change', () => {
    showTitle();
    try { localStorage.setItem(PROTOCOL_KEY, protocol.value); } catch {}
  });
  cancel.addEventListener('click', () => { form.hidden = true; say(''); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const via = protocol.value === 'ipfs' ? 'ipfs' : 'hyper';
    const named = title.value.trim();
    if (via === 'hyper' && !named) {
      say('Give the site a title to publish it to Hyper.', 'error');
      title.focus();
      return;
    }
    for (const c of [protocol, title, send, cancel, publishBtn]) c.disabled = true;
    say(via === 'hyper' ? 'Publishing to Hyper...' : 'Publishing to IPFS...');
    try {
      const files = site.files.map(f => new File([f.text], f.path, { type: SITE_TYPES[f.path.slice(f.path.lastIndexOf('.') + 1).toLowerCase()] }));
      const folder = via === 'hyper' ? sitePublishFolder(named) : siteFolder(named || sitePageTitle(site));
      const url = siteLink(await publish({ protocol: via, files, folder, driveName: SITE_DRIVE, origin: location.href }), site);
      msgEl._site = siteRecord({ links: [...(msgEl._site?.links || []), { url, title: named }] });
      drawLinks();
      form.hidden = true;
      say('');
      onSaved();
    } catch (err) {
      say(errorLine(err), 'error');
    } finally {
      for (const c of [protocol, title, send, cancel, publishBtn]) c.disabled = false;
    }
  });
}

// An error in a line: the main process wraps what it throws.
function errorLine(err) {
  const text = String(err?.message || err || 'Something went wrong.').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  return text.split('\n')[0].slice(0, 200);
}
