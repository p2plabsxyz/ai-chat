// What a message has under it, in AI Chat's own chats (llm-chat.js) and in
// an agent's (agents-ui.js) alike: Read more on a long one of the person's,
// Copy, Edit and its box, Retry, and Read aloud with the voice from
// Settings. The message boxes grow with their words and expand
// (growingBox). Speaking a message into the box is dictation.js.

import { Player, speechLang } from './voice.js';

// PeerSky's own words for a computer that cannot make pictures or speak
// whatever models it has ("Making pictures needs macOS 26 or later. Update
// macOS to use it."): AI Chat says them as they are.
const CANNOT = /^(?:Making pictures needs macOS|Voice needs macOS|Pictures cannot be made on this kind of computer|Voice is not available on this kind of computer|This copy of PeerSky has no voice engine)[^\n]{0,120}$/;
export function cannotText(why) {
  return typeof why === 'string' && CANNOT.test(why) ? why : '';
}

// An error as the person reads it: without Electron's and JavaScript's
// words before it.
export function errorText(err) {
  const msg = String(err?.message || err || 'Something went wrong')
    .replace(/^Error invoking remote method '[^']*': /, '').replace(/^[A-Za-z]*Error: /, '');
  // The engine's words come with llama.cpp's own log lines after them:
  // said plainly, as P2PMD and PeerPad say it.
  if (/^llama\.cpp stopped/.test(msg)) return 'The model stopped while it was writing.';
  return msg;
}

// The voice: Settings' choice, on this computer. null in a PeerSky without it.
export function voiceBridge() {
  return window._llmBridge?.voice || null;
}

// A short line above a message box (el) that goes after a while.
export function sayIn(el) {
  let timer = 0;
  return (text, { long = false } = {}) => {
    clearTimeout(timer);
    el.textContent = text || '';
    el.hidden = !text;
    if (text) timer = setTimeout(() => { el.hidden = true; }, long ? 14000 : 7000);
  };
}

// An action under a message: the icon alone, named for screen readers.
export function actionButton(src, label) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'msg-action-btn';
  btn.title = label;
  btn.setAttribute('aria-label', label);
  const icon = document.createElement('span');
  icon.className = 'icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.style.setProperty('--icon', `url(${src})`);
  btn.appendChild(icon);
  return btn;
}

export function copyText(text) {
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
  else fallbackCopy(text);
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  document.body.appendChild(ta);
  ta.focus(); ta.select();
  try { document.execCommand('copy'); } catch {}
  document.body.removeChild(ta);
}

/** Copy, which says so for a moment. text() gives the words when it is pressed. */
export function copyButton(text) {
  const btn = actionButton('./assets/svg/copy.svg', 'Copy');
  btn.addEventListener('click', () => {
    copyText(text());
    btn.classList.add('done');
    btn.title = 'Copied';
    setTimeout(() => { btn.classList.remove('done'); btn.title = 'Copy'; }, 1200);
  });
  return btn;
}

// A long message shows its first lines, with Read more to open the rest, so
// one long paste does not push the chat out of view. PeerChat's rule
// (src/pages/p2p/peerchat/lib/read-more.js), read from the text.
export const READ_MORE_CHARS = 600;
export const READ_MORE_LINES = 12;

export function isLongMessage(text) {
  const s = typeof text === 'string' ? text : '';
  if (s.length > READ_MORE_CHARS) return true;
  let lines = 1;
  for (let at = s.indexOf('\n'); at !== -1; at = s.indexOf('\n', at + 1)) {
    if (++lines > READ_MORE_LINES) return true;
  }
  return false;
}

let folds = 0;

/**
 * The person's message in `bubble`, folded with Read more after it when
 * `text` is long, and unfolded when it is not (again after an edit). Only
 * what shows is cut: Copy and Edit take the whole text.
 */
export function foldLong(bubble, text) {
  let more = bubble._more;
  if (!isLongMessage(text)) {
    bubble.classList.remove('msg-collapsed');
    more?.remove();
    bubble._more = null;
    return;
  }
  if (!more) {
    if (!bubble.id) bubble.id = `msg-body-${++folds}`;
    more = document.createElement('button');
    more.type = 'button';
    more.className = 'msg-read-more';
    more.setAttribute('aria-controls', bubble.id);
    more.addEventListener('click', () => {
      const open = bubble.classList.toggle('msg-collapsed') === false;
      showFold(bubble, more);
      if (!open) bubble.scrollIntoView({ block: 'nearest' });
    });
    bubble.after(more);
    bubble._more = more;
  }
  bubble.classList.add('msg-collapsed');
  showFold(bubble, more);
}

function showFold(bubble, more) {
  const open = !bubble.classList.contains('msg-collapsed');
  more.textContent = open ? 'Show less' : 'Read more';
  more.setAttribute('aria-expanded', String(open));
}

/**
 * A message box as tall as its words, up to `max` pixels, and its Expand
 * (to go with its other controls) for a tall box, and Collapse back.
 * always: Expand shows with any words (the edit box); else only once they
 * fill the box. fit() after the words change, set(false) once they are sent.
 */
export function growingBox(box, { max = 160, always = false } = {}) {
  const button = actionButton('./assets/svg/arrows-angle-expand.svg', 'Expand');
  button.classList.add('box-expand');
  button.hidden = !always;
  const fit = () => {
    const big = box.classList.contains('big');
    // Tall by its CSS. A box with no width yet (a tab restored in the
    // background) is measured once it has one.
    if (big) box.style.height = '';
    else if (box.clientWidth) {
      box.style.height = 'auto';
      box.style.height = Math.min(box.scrollHeight, max) + 'px';
    }
    button.hidden = !(always || big || box.scrollHeight > max);
  };
  const set = (big) => {
    box.classList.toggle('big', big);
    const label = big ? 'Collapse' : 'Expand';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.querySelector('.icon').style.setProperty('--icon', `url(./assets/svg/arrows-angle-${big ? 'contract' : 'expand'}.svg)`);
    fit();
  };
  // The box's own controls stay in view as it grows.
  button.addEventListener('click', () => {
    set(!box.classList.contains('big'));
    box.focus();
    button.scrollIntoView({ block: 'nearest' });
  });
  return { button, fit, set };
}

/**
 * Edit under a message, and the box it opens with Send and Cancel. The box
 * grows with the words and expands (growingBox). text() gives the words to
 * start from; send(words) is Send, with the box still open: it closes the
 * box (close()) once it takes the words.
 */
export function editAction(text, send) {
  const area = document.createElement('div');
  area.className = 'msg-edit-area';
  const box = document.createElement('textarea');
  box.className = 'msg-edit-textarea';
  box.setAttribute('aria-label', 'Edit message');
  const size = growingBox(box, { max: 320, always: true });
  box.addEventListener('input', size.fit);
  const buttons = document.createElement('div');
  buttons.className = 'msg-edit-btns';
  const sendBtn = document.createElement('button');
  sendBtn.className = 'msg-edit-send';
  sendBtn.textContent = 'Send';
  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'msg-edit-cancel';
  cancelBtn.textContent = 'Cancel';
  const close = () => {
    area.classList.remove('open');
    size.set(false);
  };
  cancelBtn.addEventListener('click', close);
  sendBtn.addEventListener('click', () => send(box.value.trim()));
  buttons.append(size.button, sendBtn, cancelBtn);
  area.append(box, buttons);
  const button = actionButton('./assets/svg/edit.svg', 'Edit');
  button.addEventListener('click', () => {
    box.value = text();
    area.classList.add('open');
    size.fit();
    box.focus();
  });
  return { button, area, close };
}

/** Retry under an answer. */
export function retryButton(run) {
  const btn = actionButton('./assets/svg/arrow-repeat.svg', 'Retry');
  btn.addEventListener('click', run);
  return btn;
}

// Speech for text, a sentence at a time, played as it comes. Resolves when
// it has all been played or was stopped; stop() stops it at once.
export function speakText(text, { lang = speechLang(text), onLevel, player = null } = {}) {
  const voice = voiceBridge();
  const own = !player;
  const out = player || new Player({ onLevel });
  let id = null;
  let stopped = false;
  const finished = (async () => {
    try {
      ({ id } = await voice.speak({ text: text.slice(0, 20000), lang }));
    } catch (err) {
      // A voice that does not speak this language reads it in English.
      if (lang === 'en' || stopped) throw err;
      ({ id } = await voice.speak({ text: text.slice(0, 20000), lang: 'en' }));
    }
    for (;;) {
      if (stopped) return;
      const step = await voice.speakNext(id);
      if (stopped || step.done) return;
      out.enqueue(step.value.pcm, step.value.sampleRate);
    }
  })();
  // Stopping ends the wait at once: a player stopped calls no onIdle.
  let idle = null;
  const played = finished.then(() => new Promise((resolve) => {
    if (stopped || !out.playing) return resolve();
    idle = resolve;
    const prev = out.onIdle;
    out.onIdle = () => { out.onIdle = prev; prev?.(); resolve(); };
  }));
  return {
    played,
    stop() {
      stopped = true;
      if (id) Promise.resolve(voice.speakStop(id)).catch(() => {});
      if (own) out.close(); else out.stop();
      idle?.();
    }
  };
}

let reading = null;

/** Stops what Read aloud is reading, in any chat. */
export function stopReading() {
  reading?.stop();
}

/**
 * Read aloud under an answer: reads `text` with the voice from Settings, or
 * stops. key: the answer, so a second press on it only stops. say: a short
 * line to the person, for a voice that is not there.
 */
export function readAloudButton(key, text, say) {
  const btn = actionButton('./assets/svg/volume-up.svg', 'Read aloud');
  btn.classList.add('msg-read-btn');
  btn.addEventListener('click', () => readAloud(key, text(), btn, say));
  return btn;
}

async function readAloud(key, text, btn, say) {
  if (reading) {
    const was = reading;
    reading.stop();
    if (was.key === key) return;
  }
  const voice = voiceBridge();
  if (!voice || !text) return;
  let status = null;
  try { status = await voice.status(); } catch {}
  if (status && status.available === false && cannotText(status.message)) {
    say(cannotText(status.message), { long: true });
    return;
  }
  if (!status?.packs?.some(p => p.kind === 'tts' && p.installed)) {
    say('No voice yet. Get one in Settings > AI / LLMs, under Voice.', { long: true });
    return;
  }
  const icon = btn.querySelector('.icon');
  const me = { key, stop: () => {} };
  reading = me;
  btn.classList.add('active');
  btn.title = 'Stop reading';
  icon.style.setProperty('--icon', 'url(./assets/svg/stop.svg)');
  const speech = speakText(text);
  me.stop = () => speech.stop();
  try {
    await speech.played;
  } catch (err) {
    say(errorText(err), { long: true });
  } finally {
    speech.stop();
    if (reading === me) reading = null;
    btn.classList.remove('active');
    btn.title = 'Read aloud';
    icon.style.setProperty('--icon', 'url(./assets/svg/volume-up.svg)');
  }
}
