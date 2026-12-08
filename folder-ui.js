// A folder a chat may work in, on the page (desktop only): the folder
// button, the folder's chip above the message box, and in an answer the
// steps it took and the card that asks before each change (ask-card.js).
// PeerSky asks the person before a folder is used, does all the file work,
// and checks every path (src/llm/folder/). This page only shows it.

import { WORDS, deniedNote, mergeSteps, stepLine } from './agents.js';
import { askCard } from './ask-card.js';
import { folderProblem, namedFolder } from './folder.js';

const api = window.aiFolder;
const button = document.getElementById('folder-btn');
const list = document.getElementById('folder-list');
const promptBox = document.getElementById('promptBox');

// By chat: the folder PeerSky allowed for it ({ name, path }), or null.
const known = new Map();
let shownFor = null;
let page = { chat: () => null, builtin: () => false, say: () => {} };

function icon(name) {
  const span = document.createElement('span');
  span.className = 'icon';
  span.style.setProperty('--icon', `url(./assets/svg/${name}.svg)`);
  return span;
}

function draw() {
  if (!button || !list) return;
  button.hidden = !api || !page.builtin();
  const folder = known.get(shownFor) || null;
  button.setAttribute('aria-pressed', String(!!folder));
  list.hidden = !folder;
  list.replaceChildren();
  if (!folder) return;
  const chip = document.createElement('span');
  chip.className = 'file-preview';
  chip.title = folder.path;
  const words = document.createElement('span');
  words.className = 'file-preview-open';
  const type = document.createElement('span');
  type.className = 'file-preview-type';
  type.appendChild(icon('folder'));
  const text = document.createElement('span');
  text.className = 'file-preview-words';
  const name = document.createElement('span');
  name.className = 'file-preview-name';
  name.textContent = folder.name;
  const meta = document.createElement('span');
  meta.className = 'file-preview-meta';
  meta.textContent = 'Folder for this chat';
  text.append(name, meta);
  words.append(type, text);
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'file-chip-remove';
  remove.setAttribute('aria-label', `Take the folder ${folder.name} away from this chat`);
  remove.title = 'Take the folder away';
  remove.appendChild(icon('x'));
  const chat = shownFor;
  remove.addEventListener('click', () => {
    known.set(chat, null);
    draw();
    Promise.resolve(api.remove(chat)).catch(() => {});
    promptBox?.focus();
  });
  chip.append(words, remove);
  list.appendChild(chip);
}

/**
 * chat(): the chat shown. builtin(): AI runs on PeerSky's built-in engine.
 * say(text): a short line above the message box.
 */
export function initFolder(how) {
  page = { ...page, ...how };
  button?.addEventListener('click', async () => {
    const chat = page.chat();
    if (!api || !chat) return;
    const res = await Promise.resolve(api.pick(chat)).catch(() => null);
    if (res?.ok) known.set(chat, res.folder);
    else if (res?.why !== 'canceled') page.say(folderProblem(res?.why));
    draw();
  });
  draw();
}

// A chat's folder as PeerSky has it now.
async function refresh(chat) {
  if (!api || !chat) return;
  const res = await Promise.resolve(api.get(chat)).catch(() => null);
  known.set(chat, res?.folder || null);
  if (shownFor === chat) draw();
}

/** The folder of the chat now shown, from PeerSky. */
export function showFolder(chat) {
  shownFor = chat;
  draw();
  return refresh(chat);
}

/** The folder a chat has now, or null. */
export function folderFor(chat) {
  return known.get(chat) || null;
}

/** A chat left for good (an incognito one): its folder goes with it. */
export function forgetFolder(chat) {
  if (!known.get(chat)) return;
  known.delete(chat);
  Promise.resolve(api?.remove(chat)).catch(() => {});
}

/**
 * A folder named in a message to this chat, as a path or in words ("the
 * sites folder on my desktop"): PeerSky asks the person in its own dialog
 * before it is used. Said above the message box when it cannot. Gives
 * { ok, why, path } for a folder named, null for none.
 */
export async function offerFolder(text, chat) {
  const path = namedFolder(text);
  if (!path || !api || !chat || !page.builtin()) return null;
  const res = await Promise.resolve(api.allow(chat, path)).catch(() => null);
  if (res?.ok) {
    known.set(chat, res.folder);
    if (shownFor === chat) draw();
    return { ok: true, why: '', path };
  }
  const words = folderProblem(res?.why, path);
  if (words) page.say(words);
  return { ok: false, why: String(res?.why || ''), path };
}

/** Whether these messages hold an answer that worked in a folder. */
export function usedFolder(els) {
  return els.some(m => m._folderSteps?.length);
}

/** An answer in a chat with a folder: { next, close, run }, as a chat stream. */
export async function openFolderStream(args) {
  const bridge = window._llmBridge;
  // Refused: the chip shows what PeerSky has, such as no folder after AI
  // was turned off and on.
  const { id, run } = await api.run(args).catch((error) => {
    refresh(args.chat);
    throw error;
  });
  let closed = false;
  return {
    run,
    next: () => bridge.iteratorNext(id),
    close() {
      if (closed) return;
      closed = true;
      try { Promise.resolve(bridge.iteratorReturn(id)).catch(() => {}); } catch {}
    }
  };
}

// The steps of an answer above its words, and under them a note when the
// person said no to one.
export function drawFolderSteps(msgEl, steps) {
  msgEl._folderSteps = Array.isArray(steps) ? steps.filter(s => s && typeof s.id === 'string').slice(0, 64) : [];
  let ol = msgEl.querySelector(':scope > .ag-steps');
  if (!ol) {
    ol = document.createElement('ol');
    ol.className = 'ag-steps';
    ol.setAttribute('aria-label', 'What it did');
    msgEl.querySelector('.msg-bubble').before(ol);
  }
  ol.replaceChildren(...msgEl._folderSteps.map(step => {
    const li = document.createElement('li');
    li.className = `ag-step ${step.status}`;
    li.textContent = stepLine(step);
    return li;
  }));
  ol.hidden = !msgEl._folderSteps.length;
  const said = deniedNote(msgEl._folderSteps);
  let note = msgEl.querySelector(':scope > .folder-note');
  if (said && !note) {
    note = document.createElement('div');
    note.className = 'msg-note folder-note';
    msgEl.querySelector('.msg-bubble').after(note);
  }
  if (note) {
    note.textContent = said;
    note.hidden = !said;
  }
}

function askBox(msgEl) {
  let box = msgEl.querySelector(':scope > .ag-ask-box');
  if (!box) {
    box = document.createElement('div');
    box.className = 'ag-ask-box';
    msgEl.querySelector('.msg-bubble').before(box);
  }
  return box;
}

/**
 * One of an answer's folder events (src/llm/folder/run.js): a step, an ask,
 * or the end. Gives the words for its Thinking line: the step it is on, or
 * that it waits for the person.
 */
export function folderEvent(msgEl, event, run) {
  if (event.step) drawFolderSteps(msgEl, mergeSteps(msgEl._folderSteps, event.step));
  if (event.done) {
    drawFolderSteps(msgEl, event.done.steps);
    endFolder(msgEl);
    return '';
  }
  if (event.ask && typeof event.ask.id === 'string') {
    const ask = event.ask;
    msgEl._ask = ask.id;
    const card = askCard(ask, {
      typeTo: () => promptBox,
      onAnswer: (allow, hadFocus) => {
        if (msgEl._ask !== ask.id) return false;
        msgEl._ask = null;
        Promise.resolve(api.answer(run, ask.id, allow)).catch(() => {});
        if (hadFocus) promptBox?.focus();
      }
    });
    askBox(msgEl).replaceChildren(card);
    // The keyboard goes to Don't allow, never to Allow, and only from an
    // empty message box, so nobody typing answers by accident.
    if ((document.activeElement === promptBox || document.activeElement === document.body) && !promptBox?.value) card._no.focus({ preventScroll: true });
    return WORDS.waiting;
  }
  return event.step?.status === 'running' ? stepLine(event.step) + '…' : '';
}

/** An answer that ended or stopped: nothing it asked waits any more. */
export function endFolder(msgEl) {
  msgEl._ask = null;
  msgEl.querySelector(':scope > .ag-ask-box')?.remove();
  msgEl.querySelector(':scope > .ag-steps')?.classList.add('stopped');
}
