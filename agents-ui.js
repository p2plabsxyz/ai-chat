// Agents in AI Chat: the list in the sidebar, an agent's chats, the editor
// that makes and changes one, sharing, and the card that asks before an
// agent changes anything. The words and small rules are in agents.js; what
// an agent does, and where it is kept, is PeerSky's (window.aiAgents).
//
// An agent's chat has the panel to itself: its own messages and message
// box, beside AI Chat's own (llm-chat.js), which is hidden meanwhile and
// carries on as it was. Its messages have what AI Chat's own have under
// them (msg-actions.js), a site in an answer shows with the same card
// (site-card.js), and its box has the microphone and voice mode.
// Everything a model or a page wrote is drawn as text (markdown.js builds
// nodes, never HTML).

import { liveMarkdown, patchChildren, renderMarkdown } from './markdown.js';
import { followList } from './queue.js';
import { answerLine, cleanRoute, waitText } from './route.js';
import { readFile } from './files.js';
import { askCard as sharedAskCard } from './ask-card.js';
import { cleanName } from './attachments.js';
import { store } from './store.js';
import { copyButton, copyText, editAction, errorText, foldLong, growingBox, readAloudButton, retryButton, sayIn, stopReading, voiceBridge } from './msg-actions.js';
import { createDictation, joinWords } from './dictation.js';
import { createVoiceMode } from './voice-mode.js';
import { isAiOff } from './ai-off.js';
import { CHAT_TITLE, chatTitle, showAgentTitle } from './tab-title.js';
import { showSite } from './site-card.js';
import { emojiPicker, hasEmoji } from './emoji-picker.js';
import {
  EMOJI, STARTING, STYLES, SWITCHES, WORDS, ago, blankAgent, canChange, deniedNote, draftKey, knowsLabel, linkOf, mayDo, memoryFromText, mergeSteps, modelNote, newChatDraft, newChatId,
  saveProblem, short, sideChats, stepLine, withStarter
} from './agents.js';

const api = window.aiAgents;
const appEl = document.getElementById('app');
const section = document.getElementById('agents-section');

// What PeerSky keeps: the agents with their chats, and the editor's limits.
let agents = [];
let fields = {};
let icons = [];
let limits = { files: 16, fileChars: 512 * 1024 };
let closed = null;
let builtin = true;
// The agent chat shown: { agentId, chatId }, or null while AI Chat's own
// chat is.
let open = null;
// Agents whose chats show under them.
const expanded = new Set();
// Runs on their way, by chat: they carry on while another chat is shown,
// and an ask in one waits there for the person to come back.
const live = new Map();
// Each agent's new chat not sent yet: New chat finds it again, with what
// was typed in it.
const fresh = new Map();
// Chats PeerSky has listed: one that goes from its list was deleted
// elsewhere. A chat it never listed (not sent yet) stays as it is.
const known = new Set();
// The editor, while it is open.
let editor = null;
let lastFocus = null;

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(className, text, onClick, { label = '', title = '' } = {}) {
  const b = el('button', className, text);
  b.type = 'button';
  if (label) b.setAttribute('aria-label', label);
  if (title || label) b.title = title || label;
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

function icon(name, size = 16) {
  const span = el('span', 'icon');
  span.setAttribute('aria-hidden', 'true');
  span.style.setProperty('--icon', `url(./assets/svg/${name}.svg)`);
  span.style.width = span.style.height = size + 'px';
  return span;
}

// An agent's picture: its emoji, or one of the app icons.
function picture(value, size = 20) {
  const box = el('span', 'ag-pic');
  box.setAttribute('aria-hidden', 'true');
  box.style.setProperty('--size', size + 'px');
  const id = typeof value === 'string' && value.startsWith('icon:') ? value.slice(5) : '';
  if (id && /^[a-z0-9-]{1,32}$/.test(id)) {
    const img = el('img');
    img.src = `peersky://static/assets/svg/${id}.svg`;
    img.alt = '';
    box.appendChild(img);
  } else {
    box.textContent = typeof value === 'string' && value ? value : '🤖';
  }
  return box;
}

function agentOf(id) {
  return agents.find((a) => a.id === id) || null;
}

// ── The panel ──────────────────────────────────────────────────────────

const panel = el('section');
panel.id = 'agent-panel';
panel.setAttribute('aria-label', 'Agent');
const head = el('div', 'ag-head');
const chatsBtn = button('icon-btn ag-chats-btn', '', () => document.getElementById('chats-btn')?.click(), { label: 'Chats' });
chatsBtn.appendChild(icon('list', 20));
const headName = el('div', 'ag-head-name');
const headEdit = button('icon-btn', '', () => openEditor(agentOf(open?.agentId)), { label: WORDS.editAgent });
headEdit.appendChild(icon('gear', 17));
head.append(chatsBtn, headName, headEdit);
const body = el('div', 'ag-body');
panel.append(head, body);
appEl.appendChild(panel);

// The chat view: messages, then the message box.
const messagesHost = el('div', 'ag-messages');
messagesHost.setAttribute('aria-live', 'polite');
const form = el('form', 'ag-form');
form.addEventListener('submit', (e) => e.preventDefault());
const composer = el('div', 'ag-composer');
const promptBox = el('textarea', 'ag-prompt');
promptBox.rows = 1;
promptBox.setAttribute('aria-label', 'Message');
const sendBtn = button('ag-send', '', () => (live.has(open?.chatId) && !promptBox.value.trim() ? stopRun() : send()), { label: 'Send', title: 'Send (Enter)' });
const sendIcon = el('img');
sendIcon.alt = '';
sendIcon.src = './assets/svg/arrow-up.svg';
sendBtn.appendChild(sendIcon);
// The microphone and voice mode, as AI Chat's own box has them.
const micBtn = button('icon-btn mic-btn', '', null, { label: 'Speak your message' });
micBtn.setAttribute('aria-pressed', 'false');
const micLevel = el('span', 'mic-level');
micLevel.setAttribute('aria-hidden', 'true');
micBtn.append(micLevel, icon('mic', 17));
const voiceBtn = button('icon-btn', '', () => {
  if (dictation.on) dictation.finish();
  stopReading();
  voiceMode.show();
}, { label: 'Voice mode', title: 'Voice mode: talk with this agent' });
voiceBtn.appendChild(icon('soundwave', 17));
voiceBtn.hidden = !voiceBridge();
// As tall as its words, up to a limit, with Expand once they fill it.
const promptSize = growingBox(promptBox);
composer.append(promptBox, promptSize.button, micBtn, voiceBtn, sendBtn);
const jumpBtn = button('jump-btn', '', null, { label: 'Jump to latest' });
jumpBtn.hidden = true;
jumpBtn.appendChild(icon('arrow-down', 16));
// A short line above the box: no voice yet, or a message that must wait.
const sayLine = el('div', 'composer-status');
sayLine.setAttribute('role', 'status');
sayLine.setAttribute('aria-live', 'polite');
sayLine.hidden = true;
const say = sayIn(sayLine);
form.append(jumpBtn, sayLine, composer);
// The list follows a run down only while the person is at its bottom, as
// AI Chat's own chats do (queue.js followList): steps, words, the status
// and an ask arriving never pull a person reading further up back down.
const { down: followDown, toBottom } = followList(messagesHost, { jump: jumpBtn });

promptBox.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
});
promptBox.addEventListener('input', () => { promptSize.fit(); updateSend(); keepDraft(); });

// Each agent chat's message box keeps its own draft, the way AI Chat's own
// chats do (store.js: kept by PeerSky, sealed), whatever is opened between.
function keepDraft() {
  if (open && !editor) store.setDraft(draftKey(fresh, open.chatId), promptBox.value);
}

// What was said goes in the box of the agent chat it was said in, or in
// that chat's draft when another is on screen now.
const dictation = createDictation({
  button: micBtn,
  say,
  where: () => open?.chatId || '',
  put(words, chat) {
    if (!chat) return;
    if (open?.chatId === chat && !editor) {
      promptBox.value = joinWords(promptBox.value, words);
      promptSize.fit();
      updateSend();
      keepDraft();
      promptBox.focus();
      promptBox.setSelectionRange(promptBox.value.length, promptBox.value.length);
    } else {
      const key = draftKey(fresh, chat);
      store.setDraft(key, joinWords(store.draft(key), words));
    }
  }
});

// Voice mode (voice-mode.js) over the agent's chat: what is said goes as a
// message, and the agent's answer is read aloud as it comes. Its steps are
// said under the circle, never read out. An ask closes it, to be answered
// by hand.
let voiceTap = null;
const voiceMode = createVoiceMode({
  root: panel,
  voice: voiceBridge,
  send: (text) => send(text, { voice: true }),
  stopAnswer: () => stopRun(),
  whenIdle: () => new Promise((resolve) => {
    const started = Date.now();
    const check = () => { if (!live.has(open?.chatId) || Date.now() - started > 5000) resolve(); else setTimeout(check, 50); };
    check();
  }),
  setTap: (tap) => { voiceTap = tap; },
  say
});

function updateSend() {
  const stop = live.has(open?.chatId) && !promptBox.value.trim();
  sendBtn.classList.toggle('busy', stop);
  sendIcon.src = stop ? './assets/svg/x.svg' : './assets/svg/arrow-up.svg';
  sendBtn.setAttribute('aria-label', stop ? 'Stop' : 'Send');
  sendBtn.title = stop ? 'Stop' : 'Send (Enter)';
}

function inAgentMode() {
  return appEl.classList.contains('agent-mode');
}

function closeChatsOverlay() {
  if (appEl.classList.contains('chats-open')) document.getElementById('chats-shade')?.click();
}

// Back to AI Chat's own chat. A run of the agent chat left goes on, and an
// ask in it waits there: leaving a chat never answers one.
function leave() {
  if (!inAgentMode()) return;
  voiceMode.close();
  body.replaceChildren();
  open = null;
  editor = null;
  appEl.classList.remove('agent-mode');
  remember();
  drawSidebar();
}

function remember() {
  try {
    if (open) sessionStorage.setItem('ai-chat-agent-open', JSON.stringify(open));
    else sessionStorage.removeItem('ai-chat-agent-open');
  } catch {}
}

// ── Messages ───────────────────────────────────────────────────────────

// Where a message is in its chat, as PeerSky keeps it: Retry and an edit
// name it so.
function placeOf(div) {
  return div.parentElement ? [...div.parentElement.children].filter((m) => m.classList.contains('message')).indexOf(div) : -1;
}

// What waits for the answer on its way in the chat on screen.
function busyHere(what) {
  if (!live.has(open?.chatId)) return false;
  say(`Wait for the answer, or stop it, before you ${what}.`);
  return true;
}

function userMessage(text) {
  const div = el('div', 'message msg-user');
  div.dataset.role = 'user';
  const bubble = el('div', 'msg-bubble', text);
  const actions = el('div', 'msg-actions');
  // Edit sends the new words from here: what came after goes.
  const edit = editAction(() => bubble.textContent, (words) => {
    if (!words || busyHere('edit')) return;
    edit.close();
    send(words, { again: { at: placeOf(div), text: words } });
  });
  actions.append(copyButton(() => bubble.textContent), edit.button);
  div.append(el('div', 'msg-role', 'You'), bubble, actions, edit.area);
  // A long one shows its first lines and Read more, as in AI Chat's own chats.
  foldLong(bubble, text);
  return div;
}

// An answer: its steps in plain words, what it asks, its words, and a
// note when it stopped short.
function answerMessage() {
  const div = el('div', 'message msg-assistant ag-answer');
  div.dataset.role = 'assistant';
  const role = el('div', 'msg-role');
  const weak = el('div', 'web-note');
  weak.hidden = true;
  const stepsEl = el('ol', 'ag-steps');
  stepsEl.setAttribute('aria-label', 'What it did');
  const askBox = el('div', 'ag-ask-box');
  const status = el('div', 'msg-thinking ag-status');
  const bubble = el('div', 'msg-bubble');
  bubble.hidden = true;
  const note = el('div', 'msg-note');
  note.hidden = true;
  const actions = el('div', 'msg-actions');
  // Retry asks its question again, for a better answer (send, again).
  const retry = retryButton(() => {
    if (!busyHere('retry')) send('', { again: { at: placeOf(div) } });
  });
  actions.append(copyButton(() => msg.text), retry, readAloudButton(div, () => (msg.failed ? '' : msg.text), say));
  div.append(role, weak, stepsEl, askBox, status, bubble, note, actions);
  const msg = {
    el: div, role, weak, stepsEl, askBox, status, bubble, note, steps: [], text: '', model: '', route: null, failed: false,
    // The model, then where it ran, as above AI Chat's answers and an
    // agent's on the phone: "Qwen3.5 4B · On Studio".
    setRole() {
      role.textContent = answerLine(msg.route, msg.model);
      role.hidden = !role.textContent;
    },
    setSteps(list) {
      msg.steps = list;
      stepsEl.replaceChildren(...list.map((step) => {
        const li = el('li', `ag-step ${step.status}`, stepLine(step));
        if (step.again) li.title = 'Asked again after a restart';
        return li;
      }));
      stepsEl.hidden = list.length === 0;
    },
    setText(text, { live: coming = false } = {}) {
      msg.text = text;
      bubble.hidden = !text;
      if (!text) { bubble.replaceChildren(); return; }
      bubble.classList.add('md');
      // Drawn whole, then only what changed goes into the page, as a chat's
      // answer is (markdown.js patchChildren): a long answer lays out its
      // new end, not all of it at every piece.
      patchChildren(bubble, renderMarkdown(coming ? liveMarkdown(text) : text, document, { onCopy: copyText }));
    },
    setStatus(text) {
      status.textContent = text || '';
      status.hidden = !text;
    },
    setNote(text, action = null) {
      note.replaceChildren();
      note.hidden = !text;
      if (!text) return;
      note.append(text + (action ? ' ' : ''));
      if (action) note.appendChild(button('msg-inline-btn', action.label, action.run));
    },
    setError(text) {
      bubble.hidden = false;
      bubble.classList.remove('md');
      bubble.textContent = '⚠️ ' + text;
      msg.text = text;
      msg.failed = true;
      if (/Settings/.test(text)) {
        const a = el('a', 'msg-settings-link', 'Open Settings > AI / LLMs');
        a.href = 'peersky://settings/llm';
        a.target = '_blank';
        a.rel = 'noopener';
        bubble.after(a);
      }
    }
  };
  msg.setRole();
  msg.setSteps([]);
  msg.setStatus('');
  return msg;
}

// "From what Studio remembers", above an answer that used another
// device's memory, as AI Chat shows it.
function memoryNote(msg, devices) {
  msg.el.querySelector('.memory-note')?.remove();
  const text = memoryFromText(devices);
  if (text) msg.role.after(el('div', 'web-note memory-note', text));
}

// A site in an answer: the card AI Chat's own answers have (site-card.js),
// with the links it was published to, which PeerSky keeps with the chat.
function siteCard(msg, agentId, chatId, saved = null) {
  showSite(msg.el, msg.text, saved, {
    onSaved: () => Promise.resolve(api.saveSite(agentId, chatId, placeOf(msg.el), msg.el._site)).catch(() => {})
  });
}

// A kept answer, drawn from the chat's record.
function keptAnswer(record, { pending = false, running = false } = {}) {
  const msg = answerMessage();
  const route = record.route ? cleanRoute(record.route) : null;
  msg.model = route?.model || '';
  msg.route = route;
  msg.setRole();
  memoryNote(msg, record.memoryFrom);
  msg.setSteps(Array.isArray(record.steps) ? record.steps : []);
  msg.setText(typeof record.content === 'string' ? record.content : '');
  if (record.limit) msg.setNote(`It stopped after ${record.limit} steps.`);
  else if (!record.stopped && deniedNote(record.steps)) msg.setNote(deniedNote(record.steps));
  if (record.stopped) {
    // A step it was on when it stopped is not going on any more.
    msg.el.classList.add('stopped');
    if (running) msg.setNote('It is still working, in another tab.');
    else if (pending) msg.setNote(WORDS.stopped, { label: WORDS.goOn, run: () => send('', { resume: true }) });
    else msg.setNote(WORDS.stopped);
  }
  return msg;
}

// The card that asks before a change (ask-card.js), answered for this run.
function askCard(entry, ask) {
  return sharedAskCard(ask, {
    typeTo: () => promptBox,
    onAnswer: (allow, hadFocus) => {
      if (entry.ask !== ask) return false;
      entry.ask = null;
      Promise.resolve(api.answer(entry.run, ask.id, allow)).catch(() => {});
      // The keyboard goes back to the message box.
      if (hadFocus && open?.chatId === entry.chatId) promptBox.focus();
      drawSidebar();
    }
  });
}

// ── A run ──────────────────────────────────────────────────────────────

function stopRun() {
  const entry = live.get(open?.chatId);
  if (!entry) return;
  entry.stopped = true;
  if (entry.stream) Promise.resolve(api.stop(entry.stream)).catch(() => {});
}

// given: words not from the box (voice mode). resume: Go on. again: Retry on
// the answer at `at`, or the question at `at` edited to `text`. voice: said
// in voice mode, and its answer is read aloud there.
async function send(given, { resume = false, again = null, voice = false } = {}) {
  if (!open || editor) return;
  const { agentId, chatId } = open;
  if (live.has(chatId)) return;
  const text = resume || again ? '' : String(typeof given === 'string' ? given : promptBox.value).trim();
  if (!resume && !again && !text) return;
  const agent = agentOf(agentId);
  if (!agent) return;
  // Sent from the box: it is empty now, and so is this chat's draft.
  if (typeof given !== 'string') {
    promptBox.value = '';
    promptSize.set(false);
    store.setDraft(draftKey(fresh, chatId), '');
  }
  // No longer the new chat waiting for this agent.
  if (fresh.get(agentId) === chatId) fresh.delete(agentId);
  const box = messagesHost.firstElementChild?.classList.contains('ag-chat') ? messagesHost.firstElementChild : chatBox();
  box.querySelector('.ag-welcome')?.remove();
  let msg;
  let question = null;
  if (resume) {
    // The answer it was on goes on in place.
    const last = box.lastElementChild;
    const steps = last?._msg?.steps || [];
    last?.remove();
    msg = answerMessage();
    msg.setSteps(steps);
  } else if (again) {
    // As PeerSky keeps it from now on: the question, with its new words for
    // an edit, and nothing after it.
    const items = [...box.children].filter((m) => m.classList.contains('message'));
    let at = again.at;
    while (again.text === undefined && at >= 0 && items[at]?.dataset.role !== 'user') at--;
    const bubble = again.text !== undefined && items[at]?.querySelector('.msg-bubble');
    if (bubble) {
      bubble.replaceChildren(again.text);
      foldLong(bubble, again.text);
    }
    for (const m of items.slice(at + 1)) m.remove();
    msg = answerMessage();
  } else {
    question = userMessage(text);
    box.appendChild(question);
    msg = answerMessage();
  }
  msg.el._msg = msg;
  msg.setStatus('Thinking…');
  box.appendChild(msg.el);
  // In its agent's list at once, as the chat PeerSky keeps it from now on
  // (sideChats), and working there until the answer is done.
  const entry = { agentId, chatId, box, msg, stream: null, run: null, ask: null, stopped: false, words: '', title: short(text, 80), at: Date.now(), voice: voice ? voiceTap : null };
  live.set(chatId, entry);
  expanded.add(agentId);
  const shownHere = () => open?.chatId === chatId && !editor;
  if (shownHere()) toBottom();
  updateSend();
  drawSidebar();
  try {
    let started;
    try {
      started = await api.run({ agent: agentId, chat: chatId, text, resume, ...(again && { again }), ...(voice && { voice: true }) });
    } catch (err) {
      // Refused before PeerSky took it: nothing was sent. What was typed
      // goes back in this chat's box, and why is said in the chat.
      if (question) {
        question.remove();
        if (!known.has(chatId) && !fresh.has(agentId)) fresh.set(agentId, chatId);
        const key = draftKey(fresh, chatId);
        if (!store.draft(key)) store.setDraft(key, text);
        if (open?.chatId === chatId && !editor && !promptBox.value) { promptBox.value = text; promptSize.fit(); }
      }
      throw err;
    }
    entry.stream = started.id;
    entry.run = started.run;
    if (entry.stopped) Promise.resolve(api.stop(entry.stream)).catch(() => {});
    for (;;) {
      const step = await api.next(entry.stream);
      if (!step || step.done) break;
      onEvent(entry, step.value || {});
      if (shownHere()) followDown();
    }
  } catch (err) {
    const text = errorText(err);
    entry.ask = null;
    entry.voice?.end({ answer: '', aborted: text === 'Stopped' || entry.stopped });
    msg.askBox.replaceChildren();
    msg.setStatus('');
    if (text === 'Stopped' || entry.stopped) {
      msg.setText('');
      msg.setNote('Stopped.', { label: WORDS.goOn, run: () => send('', { resume: true }) });
    } else {
      msg.setText('');
      msg.setError(text);
      // What it had done is kept, to go on from once the problem is gone.
      if (msg.steps.length) msg.setNote(WORDS.stopped, { label: WORDS.goOn, run: () => send('', { resume: true }) });
    }
  } finally {
    live.delete(chatId);
    updateSend();
    await refresh();
  }
}

function onEvent(entry, event) {
  const { msg } = entry;
  const tap = entry.voice;
  if (event.start) {
    msg.model = short(event.start.model, 60);
    msg.setRole();
    msg.weak.textContent = WORDS.weak;
    msg.weak.hidden = event.start.weak !== true;
  }
  if (event.turn) {
    entry.words = '';
    msg.setText('');
    msg.setStatus('Thinking…');
    tap?.restart();
  }
  if (event.route) {
    msg.route = cleanRoute(event.route);
    msg.setRole();
  }
  if (event.memory) memoryNote(msg, event.memory.devices);
  // A wait for room before it starts, or a device gone quiet part way
  // ("Studio is not answering. Still trying."), in AI Chat's own words.
  if ('waiting' in event) {
    msg.setStatus(event.waiting ? waitText(event.waiting, { model: msg.model }) : entry.words ? '' : 'Thinking…');
    tap?.step(event.waiting ? waitText(event.waiting, { model: msg.model }) : '');
  }
  if (event.retry) {
    entry.words = '';
    msg.setText('');
    msg.setStatus(WORDS.retry);
    tap?.restart();
  }
  if (event.limit) msg.setNote(`It stopped after ${event.limit.steps} steps.`);
  if (event.step) {
    // What it said before calling a tool is not its answer.
    entry.words = '';
    msg.setText('');
    msg.setSteps(mergeSteps(msg.steps, event.step));
    msg.setStatus(event.step.status === 'running' ? stepLine(event.step) + '…' : event.step.status === 'asking' ? '' : 'Thinking…');
    // Voice mode says the step under its circle, and reads none of it.
    tap?.restart();
    tap?.step(event.step.status === 'running' ? stepLine(event.step) + '…' : '');
  }
  if (event.ask) {
    entry.ask = event.ask;
    msg.setStatus('');
    // Allow and Don't allow are pressed by hand: voice mode steps aside for
    // the card, and the run goes on.
    if (tap) {
      tap.end({ answer: '' });
      entry.voice = null;
      voiceMode.close();
    }
    const card = askCard(entry, event.ask);
    msg.askBox.replaceChildren(card);
    // For the keyboard: the focus goes to Don't allow, never to Allow, and
    // only from an empty message box, so nobody typing answers by accident.
    // In a chat not on screen the ask waits for the person, and its row in
    // the list says so; only its own two buttons answer it.
    if (open?.chatId === entry.chatId && !editor && (document.activeElement === promptBox || document.activeElement === document.body) && !promptBox.value) card._no.focus({ preventScroll: true });
    drawSidebar();
  }
  if (event.pdf) readPdf(entry, event.pdf);
  if (typeof event.content === 'string') {
    entry.words += event.content;
    msg.setStatus('');
    msg.setText(entry.words, { live: true });
    tap?.delta(event.content);
  }
  if (event.done) {
    tap?.end({ answer: event.done.content || '' });
    msg.setStatus('');
    msg.askBox.replaceChildren();
    msg.setSteps(Array.isArray(event.done.steps) ? event.done.steps : msg.steps);
    msg.setText(event.done.content || '');
    if (!event.done.content) msg.setError('No answer');
    else siteCard(msg, entry.agentId, entry.chatId);
    if (event.done.limit) msg.setNote(`It stopped after ${event.done.limit} steps.`);
    else if (deniedNote(msg.steps)) msg.setNote(deniedNote(msg.steps));
  }
}

// A PDF a link points to, read with the reader attached PDFs get
// (files.js), its text only, and handed back to the run that asked.
async function readPdf(entry, pdf) {
  let text = null;
  try {
    const file = new File([pdf.bytes], 'page.pdf', { type: 'application/pdf' });
    const { items } = await readFile(file, { vision: false });
    text = items.filter((i) => typeof i.text === 'string').map((i) => i.text).join('\n');
  } catch {
    text = null;
  }
  Promise.resolve(api.pdf(entry.run, pdf.id, text)).catch(() => {});
}

// ── A chat ─────────────────────────────────────────────────────────────

function chatBox() {
  const box = el('div', 'ag-chat');
  messagesHost.replaceChildren(box);
  return box;
}

// An empty chat: who the agent is, its starters, and where it runs.
function welcome(agent) {
  const w = el('div', 'ag-welcome');
  w.appendChild(picture(agent.picture, 56));
  w.appendChild(el('h2', '', agent.name));
  const about = STARTING[agent.id] && agent.instructions ? STARTING[agent.id] : short(agent.instructions.split('\n')[0], 160);
  if (about) w.appendChild(el('p', 'start-trust', about));
  if (agent.starters.length) {
    const grid = el('div', 'start-grid');
    for (const starter of agent.starters) {
      const card = button('start-card', '', () => {
        promptBox.value = withStarter(promptBox.value, starter);
        promptSize.fit();
        updateSend();
        keepDraft();
        promptBox.focus();
        promptBox.setSelectionRange(promptBox.value.length, promptBox.value.length);
      });
      card.appendChild(el('span', 'start-card-prompt', starter));
      grid.appendChild(card);
    }
    w.appendChild(grid);
  }
  const note = el('p', 'ag-model-note');
  note.setAttribute('role', 'status');
  note.hidden = true;
  w.appendChild(note);
  w.appendChild(el('p', 'start-trust', WORDS.own));
  Promise.resolve(api.model(agent)).then((model) => {
    const text = builtin ? modelNote(model) : WORDS.notBuiltin;
    note.textContent = text;
    note.hidden = !text;
  }, () => {});
  return w;
}

let asked = 0;
// An agent chat on screen: a kept one by its id, or with no id the agent's
// new chat (the one left waiting, with its draft, or a new one).
async function enter(agentId, chatId = null) {
  const agent = agentOf(agentId);
  if (!agent) return;
  const mine = ++asked;
  editor = null;
  const id = chatId || fresh.get(agentId) || newChatId();
  // Voice mode talks with the chat it was opened over.
  if (open?.chatId !== id) voiceMode.close();
  if (!chatId) fresh.set(agentId, id);
  open = { agentId, chatId: id };
  expanded.add(agentId);
  appEl.classList.add('agent-mode');
  closeChatsOverlay();
  remember();
  headName.replaceChildren(picture(agent.picture, 22), el('span', '', agent.name));
  headEdit.hidden = false;
  body.replaceChildren(messagesHost, form);
  promptBox.placeholder = `Message ${agent.name}…`;
  promptBox.value = store.draft(draftKey(fresh, id));
  promptSize.fit();
  const running = live.get(open.chatId);
  if (running) {
    messagesHost.replaceChildren(running.box);
  } else {
    const box = chatBox();
    const kept = chatId ? await Promise.resolve(api.chat(agentId, chatId)).catch(() => null) : null;
    if (mine !== asked) return;
    const records = Array.isArray(kept?.messages) ? kept.messages : [];
    if (!records.length) box.appendChild(welcome(agent));
    records.forEach((record, i) => {
      if (record?.role === 'user') box.appendChild(userMessage(String(record.content || '')));
      else if (record?.role === 'assistant') {
        const last = i === records.length - 1;
        const msg = keptAnswer(record, { pending: last && kept.pending === true, running: last && kept.running === true });
        msg.el._msg = msg;
        if (!record.stopped) siteCard(msg, agentId, id, record.site);
        box.appendChild(msg.el);
      }
    });
  }
  toBottom();
  updateSend();
  drawSidebar();
  // An ask that waited while the person was elsewhere: the focus goes to
  // its Don't allow, as when an ask comes, when the box is empty.
  const waiting = running?.ask ? running.msg.askBox.querySelector('.ag-ask') : null;
  if (waiting && !promptBox.value) waiting._no.focus({ preventScroll: true });
  else promptBox.focus();
}

// ── The sidebar ────────────────────────────────────────────────────────

const menu = el('div', 'ctx-menu');
menu.id = 'ag-ctx-menu';
menu.setAttribute('role', 'menu');
document.body.appendChild(menu);
// The options button the menu was opened from.
let menuFrom = null;

function closeMenu({ back = false } = {}) {
  if (!menu.classList.contains('open')) return;
  menu.classList.remove('open');
  menuFrom?.setAttribute('aria-expanded', 'false');
  // Closed with the keyboard: the focus goes back to its button, when the
  // list was not drawn again meanwhile.
  if (back && menuFrom?.isConnected) menuFrom.focus();
  menuFrom = null;
}

document.addEventListener('click', () => closeMenu());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu({ back: true }); });
// The arrow keys move through the menu, round and round.
menu.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const all = [...menu.querySelectorAll('button')];
  const at = all.indexOf(document.activeElement);
  all[(at + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
});

function showMenu(e, items) {
  e.stopPropagation();
  closeMenu();
  menu.replaceChildren(...items.map(([label, run, danger]) => {
    const item = button(danger ? 'danger' : '', label, () => { closeMenu(); run(); });
    item.setAttribute('role', 'menuitem');
    return item;
  }));
  menuFrom = e.currentTarget;
  menuFrom.setAttribute('aria-expanded', 'true');
  const at = menuFrom.getBoundingClientRect();
  menu.style.top = Math.min(at.bottom, window.innerHeight - 40 * items.length - 12) + 'px';
  menu.style.left = Math.min(at.left, window.innerWidth - 220) + 'px';
  menu.classList.add('open');
  menu.querySelector('button')?.focus();
}

// The options button at the end of a row. It is in the page at all times,
// for the keyboard and a screen reader, and seen when its row is pointed
// at or holds the focus, or always where nothing hovers (agents.css).
function dots(label, items) {
  const b = button('history-item-dots', '', (e) => showMenu(e, items()), { label });
  b.setAttribute('aria-haspopup', 'menu');
  b.setAttribute('aria-expanded', 'false');
  const img = el('img');
  img.src = './assets/svg/three-dots-vertical.svg';
  img.alt = '';
  b.appendChild(img);
  return b;
}

// The tab is named after the agent's chat on screen, as its list names it
// (tab-title.js), and an agent's new chat or its editor is "AI Chat". Back
// in AI Chat's own chat, that chat's name shows again.
function showTitle() {
  if (!inAgentMode()) return showAgentTitle(null);
  if (editor || !open) return showAgentTitle(CHAT_TITLE);
  const chat = agentOf(open.agentId)?.chats.find((c) => c.id === open.chatId);
  showAgentTitle(chatTitle({ name: chat?.title || live.get(open.chatId)?.title }));
}

function drawSidebar() {
  if (!section) return;
  showTitle();
  section.replaceChildren();
  if (closed === 'ai_off') return;
  const top = el('div', 'ag-side-head');
  const title = el('span', 'ag-side-title', WORDS.section);
  title.id = 'ag-side-title';
  top.appendChild(title);
  if (!closed) {
    const add = button('icon-btn', '', () => openEditor(null), { label: WORDS.newAgent });
    add.appendChild(icon('plus', 22));
    top.appendChild(add);
  }
  section.appendChild(top);
  if (closed) {
    section.appendChild(el('div', 'ag-side-empty', closed === 'incognito' ? WORDS.incognito : 'The agents on this computer could not be opened.'));
    return;
  }
  const list = el('div', 'ag-side-list');
  list.setAttribute('role', 'list');
  list.setAttribute('aria-labelledby', 'ag-side-title');
  agents.forEach((agent, n) => {
    const shown = expanded.has(agent.id);
    const runs = [...live.values()].filter((e) => e.agentId === agent.id);
    const onScreen = open?.agentId === agent.id && !editor;
    // An agent's chats are under it, as AI Chat's own are in their list:
    // its row only shows or hides them, and never changes the chat on
    // screen. Hidden, it still shows that one of them is working.
    const item = el('div', 'ag-side-agent' + ((editor ? editor.agentId : open?.agentId) === agent.id ? ' current' : '') + (!shown && runs.length ? ' generating' : ''));
    item.setAttribute('role', 'listitem');
    const row = button('ag-side-row', '', () => {
      if (expanded.has(agent.id)) expanded.delete(agent.id);
      else expanded.add(agent.id);
      drawSidebar();
      section.querySelector(`.ag-side-row[data-n="${n}"]`)?.focus();
    }, { title: `${shown ? 'Hide' : 'Show'} the chats with ${agent.name}` });
    row.dataset.n = String(n);
    row.setAttribute('aria-expanded', String(shown));
    row.setAttribute('aria-controls', `ag-chats-${n}`);
    row.append(picture(agent.picture, 20), el('span', 'ag-side-name', agent.name));
    item.append(row, dots(`Options for ${agent.name}`, () => [
      [WORDS.newChat, () => enter(agent.id)],
      [WORDS.editAgent, () => openEditor(agent)],
      ['Share', () => shareAgent(agent)],
      ['Delete agent', () => confirmDelete(agent), true]
    ]));
    list.appendChild(item);
    if (!shown) return;
    const chats = el('div', 'ag-side-chats');
    chats.id = `ag-chats-${n}`;
    chats.setAttribute('role', 'list');
    chats.setAttribute('aria-label', `Chats with ${agent.name}`);
    // New chat first, as AI Chat's own + is: it is on screen while the chat
    // shown is this agent's and not sent yet.
    const kept = sideChats(agent.chats, runs.map((e) => ({ id: e.chatId, title: e.title, at: e.at })));
    const isNew = onScreen && !kept.some((c) => c.id === open.chatId);
    const start = el('div', 'ag-side-chat ag-side-new' + (isNew ? ' active' : ''));
    start.setAttribute('role', 'listitem');
    const begin = button('ag-side-chat-row', '', () => enter(agent.id), { label: `New chat with ${agent.name}` });
    begin.append(icon('plus', 14), el('span', 'ag-side-chat-title', WORDS.newChat));
    start.appendChild(begin);
    chats.appendChild(start);
    for (const chat of kept.slice(0, 30)) {
      const run = live.get(chat.id);
      const line = el('div', 'ag-side-chat' + (onScreen && open.chatId === chat.id ? ' active' : '') + (run ? ' generating' : '') + (run?.ask ? ' asking' : ''));
      line.setAttribute('role', 'listitem');
      const go = button('ag-side-chat-row', '', () => enter(agent.id, chat.id));
      // Working: the dot after its name, as AI Chat's own chats have. An
      // ask waiting in it says so in place of its time.
      go.append(el('span', 'ag-side-chat-title', chat.title || 'Untitled'), el('span', 'ag-side-chat-time', run?.ask ? WORDS.waiting : ago(chat.at)));
      line.append(go, dots(`Options for the chat ${chat.title || 'Untitled'}`, () => [
        ['Rename', () => renameChat(agent, chat)],
        [WORDS.fromChat, () => draftFrom(chat.id, agent.id)],
        ['Delete', () => confirmDeleteChat(agent, chat), true]
      ]));
      chats.appendChild(line);
    }
    list.appendChild(chats);
  });
  section.appendChild(list);
  if (!agents.length) section.appendChild(el('div', 'ag-side-empty', WORDS.empty));
  section.appendChild(button('ag-side-link', WORDS.addInvite, () => addFromInvite()));
  section.appendChild(el('div', 'ag-side-title ag-side-chats-title', 'Chats'));
}

async function refresh() {
  let got = null;
  try { got = await api.list(); } catch { got = null; }
  if (!got) return;
  agents = Array.isArray(got.agents) ? got.agents : [];
  closed = got.closed || null;
  builtin = got.builtin !== false;
  if (got.fields) fields = got.fields;
  if (Array.isArray(got.icons)) icons = got.icons;
  if (got.limits) limits = got.limits;
  // The agent on screen went: back to AI Chat's own chat. Its chat went
  // (Clear memory, or deleted in another tab): a new chat with it. A chat
  // PeerSky never listed (not sent yet, or refused) stays as it is.
  if (open && !agentOf(open.agentId)) leave();
  else if (open && !editor && !live.has(open.chatId) && known.has(open.chatId) && !agentOf(open.agentId).chats.some((c) => c.id === open.chatId)) enter(open.agentId);
  for (const agent of agents) for (const chat of agent.chats) known.add(chat.id);
  for (const id of fresh.keys()) if (!agentOf(id)) fresh.delete(id);
  drawSidebar();
}

// ── Small dialogs ──────────────────────────────────────────────────────

function dialog(title, build, { wide = false } = {}) {
  lastFocus = document.activeElement;
  const overlay = el('div', 'modal-overlay open ag-modal');
  const box = el('div', 'modal-box' + (wide ? ' ag-wide' : ''));
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', title);
  box.appendChild(el('h4', '', title));
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
    if (lastFocus?.isConnected) lastFocus.focus();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key !== 'Tab') return;
    // The focus stays in the dialog.
    const stops = [...box.querySelectorAll('button, textarea, input, select, [tabindex="0"]')].filter((n) => !n.disabled && n.offsetParent !== null);
    if (!stops.length) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', onKey, true);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
  build(box, close);
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  (box.querySelector('[data-first]') || box.querySelector('button, textarea, input'))?.focus();
  return close;
}

function confirmBox(title, textBody, yesLabel, run) {
  dialog(title, (box, close) => {
    if (textBody) box.appendChild(el('p', '', textBody));
    const row = el('div', 'modal-actions');
    const no = button('btn-cancel', 'Cancel', close);
    no.dataset.first = '1';
    row.append(no, button('btn-danger', yesLabel, async () => { close(); await run(); }));
    box.appendChild(row);
  });
}

function confirmDelete(agent) {
  confirmBox(WORDS.remove, agent.name, 'Delete', async () => {
    await api.remove(agent.id);
    // The drafts of its chats go with them.
    for (const chat of agent.chats) store.setDraft(chat.id, '');
    store.setDraft(newChatDraft(agent.id), '');
    fresh.delete(agent.id);
    if (open?.agentId === agent.id) leave();
    await refresh();
  });
}

function confirmDeleteChat(agent, chat) {
  confirmBox('Delete this chat?', chat.title || 'Untitled', 'Delete', async () => {
    await api.removeChat(agent.id, chat.id);
    store.setDraft(chat.id, '');
    live.delete(chat.id);
    if (open?.chatId === chat.id) await enter(agent.id);
    await refresh();
  });
}

function renameChat(agent, chat) {
  dialog('Rename chat', (box, close) => {
    const input = el('input', 'rename-field');
    input.type = 'text';
    input.maxLength = 200;
    input.value = chat.title || '';
    input.setAttribute('aria-label', 'Chat name');
    const save = async () => {
      const title = input.value.trim();
      close();
      if (title) { await api.renameChat(agent.id, chat.id, title); await refresh(); }
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    const row = el('div', 'modal-actions');
    row.append(button('btn-cancel', 'Cancel', close), button('ag-primary', 'Save', save));
    box.append(input, row);
  });
}

async function shareAgent(agent) {
  const got = await Promise.resolve(api.invite(agent.id)).catch(() => null);
  dialog(`Share ${agent.name}`, (box, close) => {
    box.appendChild(el('p', '', WORDS.share));
    const row = el('div', 'modal-actions');
    if (got?.ok) {
      const text = el('textarea', 'ag-invite-text');
      text.readOnly = true;
      text.rows = 4;
      text.value = got.invite;
      text.setAttribute('aria-label', 'The invite');
      text.addEventListener('focus', () => text.select());
      box.appendChild(text);
      const copy = button('ag-primary', WORDS.copy, async () => {
        try {
          await navigator.clipboard.writeText(got.invite);
        } catch {
          text.select();
          try { document.execCommand('copy'); } catch {}
        }
        copy.textContent = WORDS.copied;
        setTimeout(() => { copy.textContent = WORDS.copy; }, 1600);
      });
      copy.dataset.first = '1';
      row.append(button('btn-cancel', 'Close', close), copy);
    } else {
      box.appendChild(el('p', 'ag-problem', 'This agent is too large to share. Shorten its instructions.'));
      row.append(button('btn-cancel', 'Close', close));
    }
    box.appendChild(row);
  }, { wide: true });
}

function addFromInvite() {
  dialog(WORDS.addInvite, (box, close) => {
    const text = el('textarea', 'ag-invite-text');
    text.rows = 3;
    text.placeholder = WORDS.paste;
    text.setAttribute('aria-label', WORDS.paste);
    text.dataset.first = '1';
    const shown = el('div', 'ag-invite-shown');
    shown.setAttribute('aria-live', 'polite');
    const row = el('div', 'modal-actions');
    const add = button('ag-primary', 'Add agent', async () => {
      add.disabled = true;
      const out = await Promise.resolve(api.addInvite(text.value)).catch(() => null);
      if (out?.ok) {
        close();
        await refresh();
        enter(out.agent.id);
      } else {
        add.disabled = false;
        shown.replaceChildren(el('p', 'ag-problem', out?.reason === 'too-many' ? 'There are too many agents. Delete one first.' : out?.reason === 'cut' ? WORDS.cutInvite : WORDS.badInvite));
      }
    });
    add.disabled = true;
    let turn = 0;
    const read = async () => {
      const mine = ++turn;
      const value = text.value.trim();
      if (!value) { shown.replaceChildren(); add.disabled = true; return; }
      const out = await Promise.resolve(api.readInvite(value)).catch(() => null);
      if (mine !== turn) return;
      add.disabled = !out?.ok;
      if (!out?.ok) {
        shown.replaceChildren(el('p', 'ag-problem', out?.reason === 'cut' ? WORDS.cutInvite : WORDS.badInvite));
        return;
      }
      // Everything it will be allowed to do, before it is added.
      const a = out.agent;
      const who = el('div', 'ag-invite-who');
      who.append(picture(a.picture, 28), el('strong', '', a.name));
      const may = mayDo(a.tools);
      const can = el('div', 'ag-invite-may');
      can.appendChild(el('div', 'ag-label', 'It will be able to:'));
      const ul = el('ul');
      for (const words of may.length ? may : ['Answer in words only']) ul.appendChild(el('li', '', words));
      can.appendChild(ul);
      const instr = el('pre', 'ag-ask-text', a.instructions || '(No instructions)');
      instr.tabIndex = 0;
      instr.setAttribute('aria-label', 'Its instructions');
      // That each change asks first, only for one that can change something.
      const asks = canChange(a.tools) ? [el('p', 'ag-invite-ask', WORDS.willAsk)] : [];
      shown.replaceChildren(who, el('div', 'ag-label', 'Instructions'), instr, can, ...asks, el('p', 'ag-invite-ask', WORDS.inviteMemory));
    };
    text.addEventListener('input', read);
    row.append(button('btn-cancel', 'Cancel', close), add);
    box.append(text, shown, row);
  }, { wide: true });
}

// "Make an agent from this chat": PeerSky drafts one from what the person
// wrote in the chat, and the editor opens on it. Nothing is saved until
// the person saves it.
async function draftFrom(chatId, agentId = null) {
  if (!chatId) return;
  openEditor(null, { busy: 'Reading what you asked for in this chat…' });
  const out = await Promise.resolve(api.draft(chatId, agentId)).catch(() => null);
  if (!editor || !editor.busy) return;
  if (out?.ok) openEditor(null, { draft: out.agent, note: out.drafted ? 'Made from your chat. Check it, then save.' : 'No model could write a draft now. Fill it in, then save.' });
  else openEditor(null, { note: out?.reason === 'empty' ? 'That chat has nothing you wrote in it yet.' : 'A draft could not be made from that chat.' });
}

// ── The editor ─────────────────────────────────────────────────────────

function field(labelText, control, hint = '') {
  const wrap = el('div', 'ag-field');
  const label = el('label', 'ag-label', labelText);
  const id = 'ag-f-' + Math.random().toString(36).slice(2, 9);
  control.id = id;
  label.htmlFor = id;
  wrap.append(label);
  if (hint) {
    const h = el('div', 'ag-hint', hint);
    h.id = id + '-hint';
    control.setAttribute('aria-describedby', h.id);
    wrap.append(h);
  }
  wrap.append(control);
  return wrap;
}

function group(title, hint = '') {
  const set = el('fieldset', 'ag-field');
  set.appendChild(el('legend', 'ag-label', title));
  if (hint) set.appendChild(el('div', 'ag-hint', hint));
  return set;
}

function check(labelText, checked, onChange, type = 'checkbox', name = '') {
  const label = el('label', 'ag-check');
  const input = el('input');
  input.type = type;
  if (name) input.name = name;
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  label.append(input, el('span', '', labelText));
  return { label, input };
}

function openEditor(agent, { draft = null, busy = '', note = '' } = {}) {
  if (closed) return;
  const existing = agent && agentOf(agent.id) ? agent : null;
  const state = JSON.parse(JSON.stringify(existing || draft || blankAgent()));
  state.knows = Array.isArray(state.knows) ? state.knows : [];
  state.starters = Array.isArray(state.starters) ? state.starters.slice(0, 4) : [];
  // The text of files added now, by name: PeerSky keeps it with the agent.
  const newFiles = new Map();
  // Where Cancel goes back to: the agent chat that was on screen, or AI
  // Chat's own chat.
  const cameFrom = editor?.cameFrom !== undefined ? editor.cameFrom : (inAgentMode() && open ? { ...open } : null);
  editor = { busy: !!busy, cameFrom, agentId: existing ? existing.id : null };
  voiceMode.close();
  appEl.classList.add('agent-mode');
  closeChatsOverlay();
  headName.replaceChildren(el('span', '', existing ? WORDS.editAgent : WORDS.newAgent));
  headEdit.hidden = true;
  const page = el('div', 'ag-editor');
  body.replaceChildren(page);
  drawSidebar();
  const back = () => {
    editor = null;
    if (cameFrom && agentOf(cameFrom.agentId)) enter(cameFrom.agentId, cameFrom.chatId);
    else { open = null; leave(); }
  };
  if (busy) {
    const wait = el('div', 'ag-editor-form');
    const cancel = button('btn-cancel', 'Cancel', back);
    wait.append(el('p', 'ag-editor-note', busy), el('div', 'ag-editor-actions'));
    wait.lastElementChild.appendChild(cancel);
    page.appendChild(wait);
    return;
  }

  const formEl = el('form', 'ag-editor-form');
  formEl.addEventListener('submit', (e) => e.preventDefault());
  if (note) formEl.appendChild(el('p', 'ag-editor-note', note));
  const problems = new Map();
  const problemEl = (key) => {
    const p = el('div', 'ag-problem');
    p.setAttribute('role', 'alert');
    p.hidden = true;
    problems.set(key, p);
    return p;
  };

  // Name and picture.
  const name = el('input', 'rename-field');
  name.type = 'text';
  name.maxLength = fields.name || 60;
  name.value = state.name;
  name.autocomplete = 'off';
  name.addEventListener('input', () => { state.name = name.value; });
  formEl.append(field('Name', name), problemEl('name'));

  const pics = group('Picture', 'An emoji or an icon.');
  const picRow = el('div', 'ag-pics');
  picRow.setAttribute('role', 'radiogroup');
  picRow.setAttribute('aria-label', 'Picture');
  // Any emoji, typed or found by its words in the picker under it.
  const own = el('input', 'rename-field ag-pic-own');
  own.type = 'text';
  own.maxLength = 32;
  own.autocomplete = 'off';
  own.placeholder = 'Or type or search an emoji';
  own.setAttribute('aria-label', 'Type or search an emoji');
  const ownBtn = button('icon-btn', '', null, { label: 'Choose emoji' });
  ownBtn.appendChild(icon('smile', 17));
  const drawPics = () => {
    const choices = [...EMOJI, ...icons.map((id) => `icon:${id}`)];
    if (state.picture && !choices.includes(state.picture)) choices.unshift(state.picture);
    picRow.replaceChildren(...choices.map((value) => {
      const b = button('ag-pic-btn' + (state.picture === value ? ' picked' : ''), '', () => { state.picture = value; own.value = ''; drawPics(); });
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(state.picture === value));
      b.setAttribute('aria-label', value.startsWith('icon:') ? `The ${value.slice(5)} icon` : value);
      b.appendChild(picture(value, 22));
      return b;
    }));
  };
  const pickOwn = (value) => { state.picture = value; drawPics(); };
  own.addEventListener('input', () => {
    const value = own.value.trim();
    if (hasEmoji(value)) pickOwn(value);
  });
  const ownPicker = emojiPicker({ field: own, button: ownBtn, onPick: pickOwn, fallback: EMOJI });
  drawPics();
  const ownRow = el('div', 'ag-pic-own-row');
  ownRow.append(own, ownBtn);
  pics.append(picRow, ownRow, ownPicker.panel, problemEl('picture'));
  formEl.appendChild(pics);

  // Instructions.
  const instructions = el('textarea', 'rename-field ag-instructions');
  instructions.rows = 6;
  instructions.maxLength = fields.instructions || 8000;
  instructions.value = state.instructions || '';
  instructions.addEventListener('input', () => { state.instructions = instructions.value; });
  formEl.append(field('Instructions', instructions, 'What it is for, how it should answer, what it should never do.'), problemEl('instructions'));

  // What it knows.
  const knows = group('What it knows', 'Notes, files and links it can read.');
  const chips = el('div', 'ag-chips');
  const picker = el('div', 'ag-picker');
  picker.hidden = true;
  const drawChips = () => {
    chips.replaceChildren(...state.knows.map((item) => {
      const words = knowsLabel(item);
      const chip = el('span', 'file-chip');
      chip.title = words.title;
      chip.append(icon(words.icon, 14), el('span', 'file-chip-name', words.label));
      const x = button('file-chip-remove', '', () => {
        state.knows = state.knows.filter((k) => k !== item);
        if (item.kind === 'file') newFiles.delete(item.name);
        drawChips();
      }, { label: `Remove ${words.label}` });
      x.appendChild(icon('x', 12));
      chip.appendChild(x);
      return chip;
    }));
    chips.hidden = state.knows.length === 0;
  };
  const addKnows = (item) => {
    const key = JSON.stringify(item);
    if (state.knows.length >= (fields.knows || 32)) { showProblem('knows', `At most ${fields.knows || 32} things.`); return; }
    if (!state.knows.some((k) => JSON.stringify({ ...k, id: undefined }) === key)) state.knows.push(item);
    drawChips();
  };
  const closePicker = () => { picker.hidden = true; picker.replaceChildren(); };
  const openPicker = (...nodes) => {
    picker.replaceChildren(...nodes);
    picker.hidden = false;
    picker.querySelector('select, input, button')?.focus();
  };
  let sources = null;
  const getSources = async () => {
    if (!sources) sources = await Promise.resolve(api.sources()).catch(() => ({ notes: [], drives: [] }));
    return sources;
  };
  const fileInput = el('input');
  fileInput.type = 'file';
  fileInput.multiple = true;
  fileInput.hidden = true;
  fileInput.id = 'ag-file-input';
  const takeFiles = async (list) => {
    for (const file of list) {
      const fileName = cleanName(file.name).slice(0, 120);
      try {
        const { items } = await readFile(file, { vision: false });
        const text = items.filter((i) => typeof i.text === 'string').map((i) => i.text).join('\n').slice(0, limits.fileChars);
        if (!text.trim()) throw new Error('no text');
        if (state.knows.filter((k) => k.kind === 'file').length >= limits.files) { showProblem('knows', `At most ${limits.files} files.`); break; }
        newFiles.set(fileName, text);
        state.knows = state.knows.filter((k) => !(k.kind === 'file' && k.name === fileName));
        addKnows({ kind: 'file', name: fileName });
        showProblem('knows', '');
      } catch {
        showProblem('knows', `${fileName} has no text an agent can read.`);
      }
    }
  };
  fileInput.addEventListener('change', () => { const list = [...fileInput.files]; fileInput.value = ''; takeFiles(list); });
  knows.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); e.stopPropagation(); knows.classList.add('drop'); } });
  knows.addEventListener('dragleave', () => knows.classList.remove('drop'));
  knows.addEventListener('drop', (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    knows.classList.remove('drop');
    takeFiles([...(e.dataTransfer.files || [])]);
  });
  const pickNote = async () => {
    const { notes } = await getSources();
    if (!notes.length) return openPicker(el('span', 'ag-hint', 'You have no P2PMD notes with a name yet.'), button('btn-cancel', 'Close', closePicker));
    const select = el('select', 'rename-field');
    select.setAttribute('aria-label', 'Note');
    for (const n of notes) select.appendChild(new Option(n.name, n.name));
    openPicker(select, button('ag-primary', 'Add', () => { addKnows({ kind: 'note', name: select.value }); closePicker(); }), button('btn-cancel', 'Cancel', closePicker));
  };
  const pickLink = () => {
    const input = el('input', 'rename-field');
    input.type = 'url';
    input.placeholder = 'https://example.com/page';
    input.setAttribute('aria-label', 'Link');
    const add = () => {
      const url = linkOf(input.value);
      if (!url) { showProblem('knows', 'That is not a web address.'); return; }
      showProblem('knows', '');
      addKnows({ kind: 'link', url });
      closePicker();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    openPicker(input, button('ag-primary', 'Add', add), button('btn-cancel', 'Cancel', closePicker));
  };
  const pickDrive = async () => {
    const { drives } = await getSources();
    if (!drives.length) return openPicker(el('span', 'ag-hint', 'You have no drives yet. Upload something in the Hyperdrive app first.'), button('btn-cancel', 'Close', closePicker));
    const select = el('select', 'rename-field');
    select.setAttribute('aria-label', 'Drive');
    for (const d of drives) select.appendChild(new Option(d.private ? `${d.name} (private)` : d.name, d.drive));
    const where = el('div', 'ag-hint');
    const listEl = el('div', 'ag-drive-list');
    let path = '/';
    const show = async () => {
      const drive = drives.find((d) => d.drive === select.value);
      where.textContent = path === '/' ? 'All of this drive' : path;
      listEl.replaceChildren(el('span', 'ag-hint', 'Reading the drive…'));
      const got = await Promise.resolve(api.driveList(select.value, path)).catch(() => null);
      const rows = [];
      if (path !== '/') rows.push(button('ag-drive-row', '↑ Up', () => { path = path.replace(/[^/]+\/$/, ''); show(); }));
      for (const entry of Array.isArray(got?.entries) ? got.entries : []) {
        rows.push(entry.folder
          ? button('ag-drive-row', `${entry.name}/`, () => { path = `${path}${entry.name}/`; show(); })
          : button('ag-drive-row', entry.name, () => { addKnows({ kind: 'drive', drive: drive.drive, name: drive.name, path: `${path}${entry.name}` }); closePicker(); }, { title: 'Add this file' }));
      }
      if (!rows.length) rows.push(el('span', 'ag-hint', got?.failed ? 'This drive could not be read now.' : 'Nothing here.'));
      listEl.replaceChildren(...rows);
    };
    select.addEventListener('change', () => { path = '/'; show(); });
    const addFolder = button('ag-primary', 'Add this folder', () => {
      const drive = drives.find((d) => d.drive === select.value);
      addKnows({ kind: 'drive', drive: drive.drive, name: drive.name, path });
      closePicker();
    });
    openPicker(select, where, listEl, addFolder, button('btn-cancel', 'Cancel', closePicker));
    show();
  };
  const adders = el('div', 'ag-adders');
  adders.append(
    button('ag-add', 'Add a note', pickNote),
    button('ag-add', 'Add from a drive', pickDrive),
    button('ag-add', 'Add a file', () => fileInput.click()),
    button('ag-add', 'Add a link', pickLink)
  );
  drawChips();
  knows.append(chips, adders, picker, fileInput, problemEl('knows'));
  formEl.appendChild(knows);

  // What it may do.
  const may = group('What it may do');
  const askSet = el('div', 'ag-sub');
  const drawAsk = () => {
    askSet.hidden = !state.tools.writeNotes;
  };
  for (const [key, words] of SWITCHES) {
    const c = check(words, state.tools[key] === true, (on) => { state.tools[key] = on; drawAsk(); askModel(); });
    may.appendChild(c.label);
    if (key === 'writeNotes') {
      const first = check('Ask me first', state.ask?.writeNotes !== 'own', () => { state.ask = { writeNotes: 'ask' }; }, 'radio', 'ag-ask');
      const second = check('Don\'t ask for notes it made', state.ask?.writeNotes === 'own', () => { state.ask = { writeNotes: 'own' }; }, 'radio', 'ag-ask');
      askSet.setAttribute('role', 'radiogroup');
      askSet.setAttribute('aria-label', 'Before it writes a note');
      askSet.append(first.label, second.label, el('div', 'ag-hint', 'Adding to a note it made needs no ask. Anything else always asks.'));
      may.appendChild(askSet);
    }
  }
  drawAsk();
  formEl.appendChild(may);

  // Model.
  const modelSet = group('Model');
  const modelNoteEl = el('div', 'ag-model-note');
  modelNoteEl.setAttribute('role', 'status');
  modelNoteEl.hidden = true;
  const named = el('select', 'rename-field');
  named.setAttribute('aria-label', 'Model by name');
  let modelTurn = 0;
  const askModel = async () => {
    const mine = ++modelTurn;
    const got = await Promise.resolve(api.model({ ...state, name: state.name || 'Agent' })).catch(() => null);
    if (mine !== modelTurn || !modelNoteEl.isConnected) return;
    const text = builtin ? modelNote(got) : WORDS.notBuiltin;
    modelNoteEl.textContent = text;
    modelNoteEl.hidden = !text;
  };
  const setModel = (model) => { state.model = model; named.disabled = model.kind !== 'name'; askModel(); };
  const auto = check('Auto', state.model?.kind !== 'name' && state.model?.kind !== 'device', () => setModel({ kind: 'auto' }), 'radio', 'ag-model');
  const byName = check('A model by its name', state.model?.kind === 'name', () => setModel({ kind: 'name', name: named.value }), 'radio', 'ag-model');
  const device = check('Only this device', state.model?.kind === 'device', () => setModel({ kind: 'device' }), 'radio', 'ag-model');
  named.addEventListener('change', () => { if (byName.input.checked) setModel({ kind: 'name', name: named.value }); });
  named.disabled = state.model?.kind !== 'name';
  if (state.model?.kind === 'name') named.appendChild(new Option(state.model.name, state.model.name));
  Promise.resolve(window._llmBridge?.models?.()).then((info) => {
    const list = (Array.isArray(info?.models) ? info.models : []).filter((m) => m && m.where !== 'the public mesh');
    const seen = new Set([...named.options].map((o) => o.value));
    for (const m of list) {
      if (seen.has(m.name)) continue;
      seen.add(m.name);
      named.appendChild(new Option(m.where ? `${m.name} (${m.where})` : m.name, m.name));
    }
    byName.input.disabled = named.options.length === 0;
  }, () => {});
  modelSet.append(
    auto.label, el('div', 'ag-hint ag-indent', 'The strongest model in your mesh that can use tools.'),
    byName.label, el('div', 'ag-indent', '')
  );
  modelSet.lastElementChild.appendChild(named);
  modelSet.append(device.label, el('div', 'ag-hint ag-indent', 'It never runs on another device.'), modelNoteEl);
  formEl.appendChild(modelSet);

  // Memory.
  const memory = group('Memory');
  const remember = check('Remember past chats with this agent', state.memory !== false, (on) => {
    state.memory = on;
    // Memory off turns the person's memory off for it too.
    if (!on) { state.aboutMe = false; aboutMe.input.checked = false; }
    aboutMe.input.disabled = !on;
  });
  const aboutMe = check(WORDS.aboutMe, state.memory !== false && state.aboutMe !== false, (on) => { state.aboutMe = on; });
  aboutMe.input.disabled = state.memory === false;
  memory.append(remember.label, aboutMe.label, el('div', 'ag-hint ag-indent', WORDS.aboutMeHint));
  if (existing) {
    const row = el('div', 'ag-forget');
    const ask = () => {
      row.replaceChildren(el('span', '', WORDS.forget), button('btn-danger', 'Forget', async () => {
        await api.forget(existing.id);
        row.replaceChildren(el('span', 'ag-hint', 'Forgotten.'));
      }), button('btn-cancel', 'Cancel', start));
      row.querySelector('button')?.focus();
    };
    const start = () => row.replaceChildren(button('ag-add', 'Forget', ask));
    start();
    memory.appendChild(row);
  }
  formEl.appendChild(memory);

  // Starters.
  const starters = group('Starters', 'Up to four prompts shown when a chat with it starts.');
  const starterList = el('div', 'ag-starters');
  const drawStarters = () => {
    const rows = state.starters.map((value, i) => {
      const input = el('input', 'rename-field');
      input.type = 'text';
      input.maxLength = fields.starter || 200;
      input.value = value;
      input.setAttribute('aria-label', `Starter ${i + 1}`);
      input.addEventListener('input', () => { state.starters[i] = input.value; });
      const row = el('div', 'ag-starter');
      const x = button('file-chip-remove', '', () => { state.starters.splice(i, 1); drawStarters(); }, { label: `Remove starter ${i + 1}` });
      x.appendChild(icon('x', 12));
      row.append(input, x);
      return row;
    });
    starterList.replaceChildren(...rows);
    if (state.starters.length < 4) starterList.appendChild(button('ag-add', 'Add a starter', () => { state.starters.push(''); drawStarters(); starterList.querySelectorAll('input')[state.starters.length - 1]?.focus(); }));
  };
  drawStarters();
  starters.append(starterList, problemEl('starters'));
  formEl.appendChild(starters);

  // Answer style.
  const style = el('select', 'rename-field');
  for (const [value, words] of STYLES) style.appendChild(new Option(words, value));
  style.value = state.style?.kind || 'none';
  const styleText = el('textarea', 'rename-field');
  styleText.rows = 2;
  styleText.maxLength = fields.style || 300;
  styleText.placeholder = 'Always end with a checklist';
  styleText.setAttribute('aria-label', 'Your own answer style');
  styleText.value = state.style?.text || '';
  styleText.hidden = style.value !== 'custom';
  style.addEventListener('change', () => { state.style = { kind: style.value, text: styleText.value }; styleText.hidden = style.value !== 'custom'; });
  styleText.addEventListener('input', () => { state.style = { kind: 'custom', text: styleText.value }; });
  formEl.append(field('Answer style', style), styleText, problemEl('style'));

  // Save, and what else can be done with it.
  const general = problemEl('');
  const actions = el('div', 'ag-editor-actions');
  const save = button('ag-primary', 'Save', async () => {
    for (const p of problems.values()) p.hidden = true;
    save.disabled = true;
    const toSave = { ...state, starters: state.starters.map((s) => s.trim()).filter(Boolean) };
    if (toSave.style?.kind === 'custom' && !toSave.style.text.trim()) toSave.style = { kind: 'none', text: '' };
    const files = [...newFiles].map(([fileName, text]) => ({ name: fileName, text }));
    const out = await Promise.resolve(api.save(toSave, files)).catch(() => ({ ok: false }));
    save.disabled = false;
    if (out?.ok) {
      editor = null;
      await refresh();
      enter(out.agent.id, existing && open?.agentId === existing.id ? open.chatId : null);
      return;
    }
    const problem = saveProblem(out);
    showProblem(problem.field, problem.text);
  });
  actions.append(save, button('btn-cancel', 'Cancel', back));
  if (existing) {
    const more = el('span', 'ag-editor-more');
    more.append(button('ag-add', 'Share', () => shareAgent(existing)), button('ag-add ag-danger', 'Delete agent', () => confirmDelete(existing)));
    actions.appendChild(more);
  }
  formEl.append(general, actions, el('p', 'ag-hint ag-own', WORDS.own));
  page.appendChild(formEl);

  function showProblem(key, text) {
    const p = problems.get(key) || general;
    p.textContent = text;
    p.hidden = !text;
    if (text) p.scrollIntoView({ block: 'nearest' });
  }
  askModel();
  name.focus();
}

// ── Wiring to AI Chat's own page ───────────────────────────────────────

function init() {
  // AI Chat's own chats and New chat take the panel back.
  document.getElementById('history-list')?.addEventListener('click', (e) => {
    if (e.target.closest('.history-item') && !e.target.closest('.history-item-dots')) leave();
  }, true);
  document.getElementById('new-chat-btn')?.addEventListener('click', leave, true);
  // "Make an agent from this chat", in a chat's own menu: which chat it
  // was opened for is read as its dots are clicked.
  let menuChat = null;
  document.getElementById('history-list')?.addEventListener('click', (e) => {
    const item = e.target.closest('.history-item-dots')?.closest('.history-item');
    if (item) menuChat = item.dataset.sessionId || null;
  }, true);
  document.getElementById('ctx-agent')?.addEventListener('click', () => {
    document.getElementById('chat-ctx-menu')?.classList.remove('open');
    if (menuChat) draftFrom(menuChat);
  });
  // AI turned off: the microphone and the voice stop now.
  document.addEventListener('peersky-ai-change', () => {
    if (!isAiOff()) return;
    voiceMode.close();
    stopReading();
    dictation.stop();
  });
  // AI turned off and on again in Settings: PeerSky marks the page, and
  // the list is read again when it is back.
  new MutationObserver(() => refresh()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-peersky-ai'] });
  // The list is read again when the page comes back: Clear memory or
  // another tab may have changed it.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
  setInterval(() => { if (document.visibilityState === 'visible' && section?.querySelector('.ag-side-chat-time')) drawSidebar(); }, 60000);
  refresh().then(async () => {
    // A reload keeps the agent chat that was on screen, with its draft: a
    // new one not sent yet comes back as that agent's new chat.
    try {
      const kept = JSON.parse(sessionStorage.getItem('ai-chat-agent-open') || 'null');
      if (!kept || !agentOf(kept.agentId)) return;
      const listed = agentOf(kept.agentId).chats.some((c) => c.id === kept.chatId);
      if (!listed && /^[a-z0-9][a-z0-9-]{0,63}$/.test(String(kept.chatId))) fresh.set(kept.agentId, kept.chatId);
      await Promise.race([store.opened, new Promise((resolve) => setTimeout(resolve, 3000))]);
      if (!open) enter(kept.agentId, listed ? kept.chatId : null);
    } catch {}
  });
}

if (api && section) init();
else if (section) section.hidden = true;
