import { liveMarkdown, patchChildren, renderMarkdown, splitThink } from './markdown.js';
import { createModelMenu } from './model-menu.js';
import {
  MAX_HELD_PICTURE_BYTES, MAX_HELD_TEXT, MAX_LOCAL_BYTES, MAX_MESSAGE_TEXT, MAX_PARTS, MAX_REMOTE_BYTES, MIN_PICTURE_SIDE,
  budgetFor, cleanAttached, cleanName, cutNote, firstKept, messageContent, nameList, pictureRoom, pictureSide, pictureTokens, picturesAgain, planFiles, sizeText, textTokens, typeText, unseenNote, utf8Length
} from './attachments.js';
import { FileProblem, keptCopy, keptPicture, problemLines, readFile, shrinkPicture, thumbOf } from './files.js';
import { openFileView } from './file-view.js';
import { followList, phaseAfter, whenSent } from './queue.js';
import { answerLine, cleanRoute, devicesText, labelFor, leavesComputer, modelName as routeModelName, splitText, stageNames, waitText, waitsOnDevices, withServed } from './route.js';
import { REPEAT_NOTE, repeatCut } from './repeat.js';
import { speechLang } from './voice.js';
import { actionButton, cannotText, copyButton, copyText, editAction, errorText, foldLong, growingBox, readAloudButton, retryButton, sayIn, stopReading, voiceBridge } from './msg-actions.js';
import { createDictation, joinWords } from './dictation.js';
import { cleanMedia, fileName, getMedia, mediaId, moveOldMedia, pictureCaption, putMedia, seconds } from './media.js';
import { store } from './store.js';
import { VOICE_ANSWERS, VOICE_MAX_TOKENS, createVoiceMode } from './voice-mode.js';
import { openAnswer } from './places.js';
import { asksPrivacy, keepsOwn, keptOwn, privacyFacts } from './privacy.js';
import { NEW_CHAT, Shelf } from './chats.js';
import { chatTitle, showChatTitle } from './tab-title.js';
import { aboutMeAnswer, answerModelIsSmall, appsAsked, asksAboutMe, asksRecent, meshEntries, memoryContextWith, pointsBack, questionsToKeep, saidOfSelf, wantsMemory, withAppEntries } from './memory.js';
import { asksPictures, memoryAbout, picturesToShow } from './memory.js';
import { askedAs, pictureAsk, pictureChange } from './picture-ask.js';
import { stepFor, stepLine, thinkingLine } from './status.js';
import { pdfExportProblem } from './pdf-export-problem.js';
import { isAiOff } from './ai-off.js';
import { needsModel, welcomeKeepsQuestion } from './app-welcome.js';
import { SITE_MAX_TOKENS, SITE_RULES, asksForSite } from './site.js';
import { showSite } from './site-card.js';
import { NEEDS_WEB, hasLinks, linkLabel, linksOf, readQuestionLinks, readingText, unreadAnswer } from './read.js';
import { drawFolderSteps, endFolder, folderEvent, folderFor, forgetFolder, initFolder, offerFolder, openFolderStream, showFolder, usedFolder } from './folder-ui.js';
import { saveAnswer, savesFile } from './folder.js';
import { asksWhole, readInParts, tooLong, withNotes } from './whole.js';
import { SYSTEM_PROMPT, askedText, isAnswer, isNotice, joinTurns, unanswered } from './prompt.js';
import { cleanVersions, switched, versionText, withEdit } from './versions.js';
import { ANSWER_NOW, ASK_FIRST, SERVICES, SLOW_AFTER, SLOW_NOTE, answersAsk, asksFirst, pickSuggestions, servicesAsked, slowAfter, trustLine } from './start.js';
import {
  FILES_WEB_RESERVE, MIN_PAGES_TOKENS, WEB_RESERVE, filesNote, isIconUrl, linkCitations, linksNote, mapRecord, mapView, noteReason, saveWeb, searchStep, showIcons, sourceHosts, sourcesList, splitSources,
  stepText, webNote, webOn, webTitle, withSources
} from './web.js';

const APP_ID  = 'ai-chat';
// How many of the newest memory entries a question's memory is picked from.
const MEMORY_LOOKBACK = 200;
// And how many of an app's own newest, for a question that names the app.
const APP_LOOKBACK = 40;
// And how many of the pictures AI Chat made, for a question about them.
const PICTURE_LOOKBACK = 40;
// An incognito chat's id starts with this: nothing keyed by it is saved.
const INCOGNITO = 'incognito-';
// AI Chat's own answers when it is asked for a picture or audio it cannot
// make here. "Settings > AI / LLMs" in them is a link.
const NO_GENERATOR = "This model writes text. It can't make pictures or audio. Get a picture or voice model in Settings > AI / LLMs.";
const NO_VOICE = 'No voice yet. Get one in Settings > AI / LLMs, under Voice, and PeerSky reads answers aloud.';
const NO_MUSIC = "PeerSky can't make music or songs. It can read text aloud with a voice from Settings > AI / LLMs.";
const NOTHING_TO_READ = 'There is nothing to read aloud yet. Ask something first, or put the words after a colon: "read aloud: hello".';
const OWN_REPLIES = new Set([NO_GENERATOR, NO_VOICE, NO_MUSIC]);
const SETTINGS_WORDS = 'Settings > AI / LLMs';

let currentSessionId     = null;
let memoryEnabled        = false;
let visionSupported      = false;
let ctxTargetSession     = null;
// The answer on its way: { sessionId, controller, msgEl, phase, reason }.
// phase is waiting, thinking or writing (queue.js); reason says why it was
// stopped: 'stop' (Stop) or 'restart' (a message came before it wrote).
let run                  = null;
// Messages sent while the answer was being written: the next answer is theirs.
let queued               = [];
// Files in the message box, read one at a time.
let pending              = [];
let reading              = Promise.resolve();
let fileSeq              = 0;
let problems             = [];
let sending              = false;
// An incognito chat: not saved, and memory is neither read nor written.
let incognito            = false;
// Web search, on unless turned off with the globe (web.js).
let web                  = webOn();
// What PeerSky said answers run on: undefined until it has answered.
let modelInfo;
let modelInfoAsked       = 0;
let modelInfoShown       = 0;
let modelInfoReady       = Promise.resolve();
// Site icons for sources, kept for this tab: a data: URL, or null for none.
const icons              = new Map();
// Voice mode, while it is open: it hears each answer as it comes.
let voiceTap             = null;
// What each chat not shown keeps: its files, draft, waiting messages, and
// its messages while its answer is on its way (chats.js).
const shelf              = new Shelf();

const messagesEl    = document.getElementById('messages');
const promptBox     = document.getElementById('promptBox');
const sendBtn       = document.getElementById('send-btn');
const sendIcon      = document.getElementById('send-icon');
const newChatBtn    = document.getElementById('new-chat-btn');
const historyList   = document.getElementById('history-list');
const attachBtn     = document.getElementById('attach-btn');
const fileInput     = document.getElementById('file-input');
const attachList    = document.getElementById('attach-list');
const statusEl      = document.getElementById('composer-status');
// A short line above the message box: files that could not be attached, a
// model that is gone. It goes after a while.
const say           = sayIn(statusEl);
const dropOverlay   = document.getElementById('drop-overlay');
const ctxMenu       = document.getElementById('chat-ctx-menu');
const renameModal   = document.getElementById('rename-modal');
const deleteModal   = document.getElementById('delete-modal');
const incognitoBtn  = document.getElementById('incognito-btn');
const incognitoNote = document.getElementById('incognito-note');
const webBtn        = document.getElementById('web-btn');
const micBtn        = document.getElementById('mic-btn');
const voiceBtn      = document.getElementById('voice-btn');
// The message box is as tall as its words, up to a limit, with Expand
// once they fill it (msg-actions.js).
const promptSize    = growingBox(promptBox);
micBtn.before(promptSize.button);

// The model menu at the bottom left of the message box (model-menu.js).
const modelMenu = createModelMenu({
  appId: APP_ID,
  mount: document.getElementById('model-slot'),
  onChange: () => { modelInfoReady = refreshModelInfo(); },
  onNotice: (text) => say(text, { long: true }),
  onList: () => updateWelcome()
});

function genSessionId() { return Math.random().toString(36).slice(2) + Date.now().toString(36); }
// Chats, drafts, names and pins are kept by PeerSky (store.js).
function getPinned()       { return store.pinned(); }
function savePinned(s)     { store.setPinned(s); }
function getTitles()       { return store.titles(); }
function saveTitle(sid, t) { store.setTitle(sid, t); }
function isIncognito(sid)  { return String(sid || '').startsWith(INCOGNITO); }

(async function init() {
  // Asked first and waited on last: the engine may still be starting.
  modelInfoReady = refreshModelInfo();
  try { memoryEnabled = window.llmMemory ? await window.llmMemory.isEnabled() : false; }
  catch { memoryEnabled = false; }

  // What PeerSky keeps of AI Chat, and the pictures and audio this page kept
  // itself before it did (media.js), moved there before any chat shows them.
  await store.open();
  await moveOldMedia().catch(() => 0);
  const savedSid = store.current;

  const saved = savedSid ? await store.chat(savedSid) : [];
  if (saved.length && savedSid) {
    currentSessionId = savedSid;
    showWelcome(false);
    drawMany(() => { for (const m of saved) addMessage(m.role, m.content, false, m.route, m.files, m.web, m); });
    highlightActiveSession(savedSid);
    toBottom();
    await keepCutAnswer(savedSid);
  } else if (savedSid && memoryEnabled && window.llmMemory) {
    try {
      const entries = await window.llmMemory.list({ sessionId: savedSid });
      if (entries.length) {
        currentSessionId = savedSid;
        showWelcome(false);
        drawMany(() => { for (const e of entries) { if (e.role !== 'system') addMessage(e.role, e.content, false, e.meta?.route, filesOf(e.meta), e.meta?.web); } });
        highlightActiveSession(savedSid);
        toBottom();
        saveMessages();
      }
    } catch { /* fall through */ }
  }

  if (!currentSessionId) {
    startNewSession();
    // The chat on screen as PeerSky quit had nothing sent yet: what was
    // typed in it is in the new chat now. Left under its old id, it was
    // never shown again.
    if (savedSid) store.moveDraft(savedSid, currentSessionId);
  }
  showDraft(loadDraft(currentSessionId));
  updateSendButton();
  initFolder({ chat: () => currentSessionId, builtin: () => modelMenu.builtin, say });
  showFolder(currentSessionId);

  await loadSidebar();
  await modelInfoReady;
  await askFromHome();
})();

// A question from PeerSky's home page, typed in its Local AI bar as on the
// phone: asked in a new chat with web search on, or, with no model to ask
// yet, left in the box to send. PeerSky gives it to this tab once.
async function askFromHome() {
  let question = null;
  try { question = await window._llmBridge?.homeQuestion?.(); } catch { return; }
  if (typeof question !== 'string' || !question.trim()) return;
  if (messagesEl.querySelector('.message')) startNewSession();
  setWeb(true);
  let info = null;
  try { info = await window._llmBridge.models(); } catch { info = null; }
  if (needsModel(info)) {
    showDraft(question);
    saveDraft(currentSessionId, question);
    promptBox.focus();
    welcomeKeepsQuestion();
    return;
  }
  send(question);
}

// A chat whose answer was cut as PeerSky quit or the page closed: its
// question and what was written of the answer go to memory now, as a
// stopped answer's do. The page had no time to keep them, and the chat list
// is read from memory: the chat showed once more, then could not be found.
async function keepCutAnswer(sessionId) {
  if (!memoryEnabled || !window.llmMemory || isIncognito(sessionId)) return;
  const chat = [...messagesEl.querySelectorAll('.message')];
  const last = chat[chat.length - 1];
  if (!last || last.dataset.role !== 'assistant' || !last._stopped) return;
  const text = bubbleText(last.querySelector('.msg-bubble'));
  if (!text.trim() || isNotice(text)) return;
  const asked = chat.slice(0, -1);
  // Kept already: it was stopped by hand, and went to memory then.
  if (!questionsToKeep(asked.map(m => ({ role: roleOf(m), kept: !m._unkept }))).length) return;
  const ts = new Date().toISOString();
  await keepQuestions(asked, sessionId, ts);
  await saveToMemory('assistant', text, sessionId, { model: String(last._route?.model || '').slice(0, 128), route: last._route || null, web: last._webNote || null, ts });
  last._ts = ts;
  saveMessages();
}

// Messages the chat is about to lose, an edited one as it stood and those
// Retry or an edit replace: what memory kept of them goes for good, so the
// chat's count is what it shows and a search finds no word that was edited
// away. Only what memory may hold: never a question it has not kept yet, a
// notice, or an answer with no words.
function forgetMessages(els) {
  const sessionId = currentSessionId;
  if (!memoryEnabled || !sessionId || isIncognito(sessionId) || typeof window.aiChatStore?.dropFromMemory !== 'function') return;
  const entries = [];
  for (const m of els) {
    const role = m.dataset.role;
    const content = bubbleText(m.querySelector('.msg-bubble'));
    if (role === 'user' ? m._unkept : (!content.trim() || isNotice(content))) continue;
    entries.push({ role, content: content.slice(0, 100000) });
  }
  if (!entries.length) return;
  return Promise.resolve(window.aiChatStore.dropFromMemory({ sessionId, entries })).then(() => loadSidebar()).catch(() => {});
}

// The chat shown, as it is now, kept by PeerSky (store.js).
function saveMessages() {
  // An incognito chat is kept nowhere.
  if (!currentSessionId || isIncognito(currentSessionId)) return;
  const msgs = [...messagesEl.querySelectorAll('.message')].map(messageRecord);
  store.saveChat(currentSessionId, msgs);
  store.setCurrent(currentSessionId);
}

// What a message says, as written: an answer shows rendered, so its text
// on the page is not the markdown it came as.
function bubbleText(bubble) {
  return typeof bubble?._raw === 'string' ? bubble._raw : (bubble?.textContent || '');
}

// The person's words in their bubble: plain text, its first lines and Read
// more when it is long. An edited first question names the tab anew.
function setQuestion(bubble, text) {
  setBubble(bubble, text);
  foldLong(bubble, text);
  updateTitle();
}

// A bubble's text: an answer is drawn from its markdown, everything else is
// plain text. The markdown never becomes HTML (markdown.js).
// live: the answer is still coming, so markers it has not closed yet are
// closed or left out for now (markdown.js liveMarkdown).
function setBubble(bubble, text, markdown = false, live = false) {
  bubble._raw = text;
  if (OWN_REPLIES.has(text)) { showNoGenerator(bubble, text); return; }
  const md = markdown && !isNotice(text);
  bubble.classList.toggle('md', md);
  if (!md) {
    bubble.textContent = text;
    showSources(bubble, []);
    return;
  }
  // An answer from the web keeps its sources at its end (web.js): they show
  // under it, and its [1], [2] link to them.
  const { answer, sources } = splitSources(text);
  // Drawn whole, then only what changed goes into the page (patchChildren).
  const drawn = renderMarkdown(live ? liveMarkdown(answer) : answer, document, { onCopy: copyText });
  linkCitations(drawn, sources, document);
  patchChildren(bubble, drawn);
  showSources(bubble, sources);
}

// The sources above an answer, drawn again only when they change. A bubble
// not yet in its message keeps them until it is (addMessage).
function showSources(bubble, sources) {
  const key = sources.map(s => s.n + ' ' + s.url).join('\n');
  bubble._sources = sources;
  const msg = bubble.parentElement;
  if (!msg) return;
  let list = msg.querySelector('.msg-sources');
  if (list && list._key === key) return;
  list?.remove();
  if (!sources.length) return;
  list = sourcesList(sources, document);
  list._key = key;
  // Above the answer and its reasoning, as the pages are read.
  (msg.querySelector('.msg-reasoning') || bubble).before(list);
  requestIcons(list);
}

// Each source's site icon, from PeerSky, in place of its letter. Asked for
// only while web search is on; icons already here show either way.
function requestIcons(list) {
  const hosts = sourceHosts(list);
  showIcons(list, Object.fromEntries(hosts.filter(h => icons.get(h)).map(h => [h, icons.get(h)])), document);
  const missing = hosts.filter(h => !icons.has(h));
  if (!missing.length || !web || typeof window._llmBridge?.webIcons !== 'function') return;
  Promise.resolve(window._llmBridge.webIcons(missing)).then((got) => {
    for (const h of missing) icons.set(h, isIconUrl(got?.[h]) ? got[h] : null);
    showIcons(list, got, document);
  }, () => {});
}

// A small map above an answer to a question about a place (web.js mapView).
function showMap(msgEl, map) {
  const view = mapView(map, document);
  if (!view) return false;
  msgEl.querySelector('.msg-map')?.remove();
  (msgEl.querySelector('.msg-sources') || msgEl.querySelector('.msg-reasoning') || msgEl.querySelector('.msg-bubble')).before(view);
  return true;
}

// An answer's map stays with it: the place and its link in the chat's
// record, the tiles in the page's own database on this computer (media.js),
// so a chat opened again shows its maps without asking OpenStreetMap again.
// An incognito chat keeps none.
async function keepMap(msgEl, map, sessionId) {
  const rec = mapRecord({ name: map.name || map.place, link: map.link });
  if (!rec) return;
  msgEl._map = rec;
  if (map.failed || isIncognito(sessionId)) return;
  const id = mediaId();
  const bytes = new TextEncoder().encode(JSON.stringify(map));
  if (await putMedia({ id, kind: 'map' }, bytes, 'application/json').catch(() => false)) rec.id = id;
}

// The map of an answer drawn from the chat's record: its tiles when this
// computer still has them, else the link to the full map.
async function showKeptMap(msgEl, value) {
  const rec = mapRecord(value);
  if (!rec) return;
  msgEl._map = rec;
  let map = null;
  if (rec.id) {
    try { map = JSON.parse(await (await getMedia(rec.id))?.blob?.text() || 'null'); } catch {}
  }
  if (!map || !showMap(msgEl, map)) showMap(msgEl, { ...rec, failed: 'gone' });
}

// The card for a site in an answer (site-card.js), with the links it was
// published to, which the chat keeps.
function showSiteOf(msgEl, answer, saved = null) {
  // Shown, it is in the chat on screen.
  showSite(msgEl, answer, saved, { onSaved: () => { if (msgEl.isConnected) saveMessages(); } });
}

// The answer to an ask for a picture or audio that no model here can make,
// with Settings > AI / LLMs as a link.
function showNoGenerator(bubble, text = NO_GENERATOR) {
  bubble.classList.remove('md');
  const [before, after] = text.split(SETTINGS_WORDS);
  const a = document.createElement('a');
  a.className = 'msg-inline-link';
  a.href = 'peersky://settings/llm';
  a.textContent = SETTINGS_WORDS;
  bubble.replaceChildren(document.createTextNode(before), a, document.createTextNode(after));
  showSources(bubble, []);
}

// A short note above an answer the web could not help with.
function setWebNote(msgEl, reason) {
  msgEl._webNote = reason || null;
  // Its own note: "From what Studio remembers" (memory-note) stays.
  let note = msgEl.querySelector('.web-note:not(.memory-note)');
  const text = webNote(reason);
  if (!text) { note?.remove(); return; }
  if (!note) {
    note = document.createElement('div');
    note.className = 'web-note';
    // At the top, under the label.
    msgEl.querySelector('.msg-role').after(note);
  }
  note.textContent = text;
}

// A message as a chat keeps it: an answer keeps where it ran, a question its
// files' names, kinds and sizes, its pictures' small copies and the ids of
// their copies kept for follow-ups (keepSent). What was read of its other
// files stays in this tab only.
function messageRecord(m) {
  const bubble = m.querySelector('.msg-bubble');
  const rec = { role: m.dataset.role, content: bubbleText(bubble) };
  // An answer still on its way: what is written so far, marked stopped, so
  // a page closed or refreshed now shows that and not a warning. When it
  // ends it is saved again as it ended.
  if (run && run.msgEl === m) {
    rec.content = typeof bubble?._raw === 'string' ? bubble._raw : '';
    rec.stopped = 'stop';
  }
  if (m._route) rec.route = m._route;
  if (m._webNote) rec.web = m._webNote;
  if (m._memoryFrom) rec.memoryFrom = m._memoryFrom;
  // It stayed on the person's own devices, and so does the rest of the chat.
  if (m._own) rec.own = true;
  if (m._attached?.length) rec.files = cleanAttached(m._attached);
  // A question memory does not have yet: it goes there with its answer.
  if (m._unkept) rec.unkept = true;
  // A picture or audio file it carries (kept in media.js, on this computer),
  // and an answer stopped for repeating itself.
  if (m._media) rec.media = m._media;
  if (m._stopped) rec.stopped = m._stopped;
  if (m._map) rec.map = m._map;
  // The links its site was published to.
  if (m._site) rec.site = m._site;
  // The steps it took in the chat's folder.
  if (m._folderSteps?.length) rec.steps = m._folderSteps;
  // When memory got it, and the other versions of an edited question.
  if (m._ts) rec.ts = m._ts;
  if (m._versions) rec.versions = m._versions.list;
  return rec;
}

// File names as memory keeps them with a question.
function filesOf(meta) {
  const names = Array.isArray(meta?.files) ? meta.files : [];
  return names.filter(n => typeof n === 'string').slice(0, 50).map(name => ({ name, kind: 'file' }));
}

// The model picked in the menu, as PeerSky's own pages ask with it. Another
// server than the built-in engine always answers with its own.
function modelArgs() {
  return modelMenu.builtin ? { model: modelMenu.value } : undefined;
}

// Which model answers and where it runs, for the new-chat screen, the
// Thinking line and which files go. Older PeerSky builds answer { model,
// vision }; newer ones add the route on the built-in engine.
async function refreshModelInfo() {
  const asked = ++modelInfoAsked;
  let info = null;
  try { info = window._llmBridge ? await window._llmBridge.modelInfo(modelArgs()) : null; }
  catch { info = null; }
  // Focus can ask again before a slow answer comes: an older answer never
  // replaces a newer one.
  if (asked < modelInfoShown) return;
  modelInfoShown = asked;
  modelInfo = info && typeof info === 'object' ? info : null;
  visionSupported = !!modelInfo?.vision;
  updateWelcome();
  showFolder(currentSessionId);
}

// Whether a question may go to another device: where the route goes, or
// with Automatic, where the models it may pick are.
function mayLeave(route, info = modelInfo) {
  return leavesComputer(route) || (!!route?.model && info?.elsewhere === true);
}

function setIncognito(on) {
  incognito = on;
  incognitoBtn.setAttribute('aria-pressed', String(on));
  incognitoBtn.title = on ? 'Leave incognito' : 'Incognito: this chat is not saved to memory';
  incognitoBtn.setAttribute('aria-label', on ? 'Leave incognito' : 'Incognito chat');
  incognitoNote.hidden = !on;
  updateGhost();
  updatePlaceholder();
}

function updatePlaceholder() {
  const words = web ? 'Search or chat' : 'Message PeerSky AI';
  promptBox.placeholder = incognito ? `${words}, incognito…` : `${words}…`;
}

// The globe: web search on or off, remembered on this computer.
function setWeb(on) {
  web = on;
  saveWeb(on);
  webBtn.setAttribute('aria-pressed', String(on));
  // With the VPN line: DuckDuckGo and the sites see the IP address.
  webBtn.title = webTitle(on);
  updatePlaceholder();
  updateWelcome();
}

// A chat's draft, kept on this computer (store.js); an incognito chat's
// only while the page is open (on the shelf).
function loadDraft(sid) {
  if (!sid || isIncognito(sid)) return '';
  return store.draft(sid);
}

function saveDraft(sid, text) {
  if (!sid || isIncognito(sid)) return;
  store.setDraft(sid, text);
}

function showDraft(text) {
  promptBox.value = text || '';
  promptSize.fit();
  updateSendButton();
}

// The list follows new words down only while the person is at its bottom.
// Scrolling up to read lets go of it (however little: the answer growing
// under a small scroll must not pull the view back), and scrolling back to
// the bottom, sending a message or Jump to latest takes hold again
// (queue.js followList, as in agent chats).
const { down: followDown, toBottom, many: drawMany } = followList(messagesEl, { jump: document.getElementById('jump-btn') });

// The chat shown now goes on the shelf: its files, its draft, and while
// its answer is on its way or messages wait for one, its messages as they
// are. Nothing of it stays on the page for the next chat.
function leaveChat() {
  const sid = currentSessionId;
  if (!sid) return;
  const els = [...messagesEl.querySelectorAll('.message')];
  // An empty new chat is not in the list to come back to: its files and
  // draft wait for the next new chat.
  if (!els.length && !isIncognito(sid)) {
    shelf.keep(NEW_CHAT, { files: moveFiles(pending, NEW_CHAT), draft: promptBox.value });
    saveDraft(NEW_CHAT, promptBox.value);
    saveDraft(sid, '');
    pending = [];
    drawChips();
    return;
  }
  const busy = (run && run.sessionId === sid) || queued.some(m => els.includes(m));
  shelf.keep(sid, { files: pending, draft: promptBox.value, els: busy ? els : null });
  saveDraft(sid, promptBox.value);
  pending = [];
  drawChips();
}

// Files going to another chat's box are read for that chat (readEntry).
function moveFiles(list, sid) {
  for (const f of list) f.sid = sid;
  return list;
}

// The messages shown give way to others (shown: the ones that come, or
// none). A picture or audio of one that leaves for good lets go of its
// bytes; a chat kept on the shelf keeps them for when it comes back.
function showMessages(shown = []) {
  const kept = new Set(shown);
  for (const entry of shelf.chats.values()) for (const m of entry.els || []) kept.add(m);
  for (const m of messagesEl.querySelectorAll('.message')) if (!kept.has(m)) releaseMedia(m);
  messagesEl.replaceChildren(...shown);
}

function releaseMedia(msgEl) {
  if (!msgEl._mediaUrl) return;
  URL.revokeObjectURL(msgEl._mediaUrl);
  msgEl._mediaUrl = null;
}

// The chat now shown takes its things off the shelf. Messages that waited
// for an answer while it was elsewhere get one now.
function enterChat(sid) {
  const kept = shelf.take(sid);
  pending = kept.files;
  drawChips();
  showDraft(kept.draft || loadDraft(sid));
  if (kept.queued.length && !run) {
    queued = kept.queued;
    runInference();
  } else if (kept.queued.length) {
    shelf.keep(sid, { queued: kept.queued });
  }
  updateSendButton();
}

function startNewSession({ incognito: on = false } = {}) {
  const left = currentSessionId;
  const empty = !messagesEl.querySelector('.message');
  // An incognito chat is gone once left, with any answer it was getting.
  if (isIncognito(left) && run && run.sessionId === left) stopAnswer();
  // A new chat started from an empty one takes its files and draft along;
  // any other chat keeps its own. One started from another chat gets what
  // an empty new chat left waiting (leaveChat).
  let carry = empty ? { files: pending, draft: promptBox.value } : null;
  if (!empty) {
    leaveChat();
    if (!on) {
      const waiting = shelf.take(NEW_CHAT);
      const draft = waiting.draft || loadDraft(NEW_CHAT);
      saveDraft(NEW_CHAT, '');
      if (waiting.files.length || draft) carry = { files: waiting.files, draft };
    }
  }
  if (isIncognito(left)) {
    shelf.drop(left);
    forgetFolder(left);
  } else if (empty && left) saveDraft(left, '');
  setIncognito(on);
  currentSessionId = (on ? INCOGNITO : '') + genSessionId();
  if (!on) store.setCurrent(currentSessionId);
  showMessages();
  pending = carry ? moveFiles(carry.files, currentSessionId) : [];
  drawChips();
  showDraft(carry ? carry.draft : '');
  if (carry) saveDraft(currentSessionId, carry.draft);
  showWelcome(true);
  highlightActiveSession(null);
  showFolder(currentSessionId);
}

// A new chat: four things to ask, picked at random, and where chats go.
function showWelcome(show) {
  let w = document.getElementById('welcome');
  if (show && !w) {
    w = document.createElement('div');
    w.id = 'welcome';
    const h = document.createElement('h2');
    h.id = 'welcome-title';
    const grid = document.createElement('div');
    grid.className = 'start-grid';
    for (const s of pickSuggestions(4)) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'start-card';
      const title = document.createElement('span');
      title.className = 'start-card-title';
      title.textContent = s.title;
      const prompt = document.createElement('span');
      prompt.className = 'start-card-prompt';
      prompt.textContent = s.prompt;
      card.append(title, prompt);
      card.addEventListener('click', () => send(s.prompt));
      grid.appendChild(card);
    }
    const p = document.createElement('p');
    p.id = 'welcome-trust';
    p.className = 'start-trust';
    w.append(h, grid, p);
    messagesEl.appendChild(w);
    updateWelcome();
  } else if (!show && w) {
    w.remove();
  }
}

// Whether a question may go to strangers' devices on the public mesh.
function publicMeshOn(raw = modelInfo?.route) {
  return !!cleanRoute(raw)?.public || modelMenu.entries.some(e => e.where === 'the public mesh');
}

// Where chats go, in the new-chat screen's words. The public mesh is named
// when a question may go there.
function updateWelcome() {
  const h = document.getElementById('welcome-title');
  if (h) h.textContent = incognito ? 'Incognito chat' : web && searchAvailable() ? 'Search or chat' : 'Ask anything';
  const p = document.getElementById('welcome-trust');
  if (!p) return;
  const publicMesh = publicMeshOn();
  p.textContent = trustLine({ builtin: modelMenu.builtin, publicMesh, incognito, web: web && searchAvailable() });
}

// Web search needs a PeerSky that has it.
function searchAvailable() {
  return typeof window._llmBridge?.searchStream === 'function';
}


async function loadSidebar() {
  if (!memoryEnabled || !window.llmMemory) {
    historyList.textContent = '';
    const d = document.createElement('div');
    d.className = 'history-empty';
    const a = document.createElement('a');
    a.href = 'peersky://settings/llm';
    a.textContent = 'Settings';
    d.append('Enable memory in ', a, ' to see history.');
    historyList.appendChild(d);
    return;
  }
  let sessions;
  try { sessions = await window.llmMemory.listSessions({ appId: APP_ID, limit: 100 }); }
  catch { sessions = []; }

  if (!sessions.length) {
    historyList.textContent = '';
    const d = document.createElement('div');
    d.className = 'history-empty';
    d.textContent = 'No history yet.';
    historyList.appendChild(d);
    return;
  }

  const pinned = getPinned();
  sessions.sort((a, b) => {
    const ap = pinned.has(a.sessionId) ? 0 : 1;
    const bp = pinned.has(b.sessionId) ? 0 : 1;
    if (ap !== bp) return ap - bp;
    return b.ts > a.ts ? 1 : -1;
  });

  historyList.textContent = '';
  for (const s of sessions) {
    const item = document.createElement('div');
    item.className = 'history-item' + (pinned.has(s.sessionId) ? ' pinned' : '');
    item.dataset.sessionId = s.sessionId;

    const info = document.createElement('div');
    info.className = 'history-item-info';
    const titleEl = document.createElement('div');
    titleEl.className = 'history-item-title';
    titleEl.textContent = getTitles()[s.sessionId] || s.title || 'Untitled';
    const metaEl = document.createElement('div');
    metaEl.className = 'history-item-meta';
    // Its time and count, kept to tell the time again as it passes.
    metaEl.dataset.ts = s.ts || '';
    metaEl.dataset.count = String(s.messageCount);
    metaEl.textContent = chatMeta(s.ts, s.messageCount);
    info.append(titleEl, metaEl);

    const dots = document.createElement('button');
    dots.className = 'history-item-dots';
    dots.title = 'Options';
    const di = document.createElement('img');
    di.src = './assets/svg/three-dots-vertical.svg';
    di.alt = '';
    dots.appendChild(di);
    dots.addEventListener('click', (e) => {
      e.stopPropagation();
      openCtxMenu(e, s.sessionId, pinned.has(s.sessionId));
    });

    item.append(info, dots);
    item.addEventListener('click', () => loadSession(s.sessionId));
    historyList.appendChild(item);
  }
  highlightActiveSession(currentSessionId);
}

// "5m ago · 4 msg" under a chat's name.
function chatMeta(ts, count) {
  return relTime(ts) + ' \u00B7 ' + count + ' msg';
}

// "just now" and "5m ago" move on by themselves: every half minute while
// the page shows, and as it comes back into view. Written once, a chat
// said "1m ago" for as long as the list stood.
function refreshChatTimes() {
  if (document.hidden) return;
  for (const el of historyList.querySelectorAll('.history-item-meta')) {
    if (!el.dataset.ts) continue;
    const text = chatMeta(el.dataset.ts, el.dataset.count);
    if (el.textContent !== text) el.textContent = text;
  }
}
setInterval(refreshChatTimes, 30000);
document.addEventListener('visibilitychange', refreshChatTimes);

function highlightActiveSession(sid) {
  for (const el of historyList.querySelectorAll('.history-item')) {
    el.classList.toggle('active', el.dataset.sessionId === sid);
  }
}

// A chat from the sidebar: as it was left when it is on the shelf (its
// answer still on its way, or messages waiting), else from this computer's
// copy, else from memory. Its files and draft come back with it. Only the
// last one clicked opens.
let sessionAsked = 0;
async function loadSession(sessionId) {
  if (sessionId === currentSessionId) return;
  const asked = ++sessionAsked;
  let draw = null;
  let fromMemory = false;
  const kept = shelf.peek(sessionId)?.els;
  if (kept) {
    draw = () => showMessages(kept);
  } else {
    const saved = await store.chat(sessionId);
    if (asked !== sessionAsked || sessionId === currentSessionId) return;
    if (saved.length) {
      draw = () => {
        showMessages();
        drawMany(() => { for (const m of saved) addMessage(m.role, m.content, false, m.route, m.files, m.web, m); });
      };
    } else {
      if (!window.llmMemory) return;
      let entries;
      try { entries = await window.llmMemory.list({ sessionId }); }
      catch { return; }
      if (!entries?.length || asked !== sessionAsked || sessionId === currentSessionId) return;
      fromMemory = true;
      draw = () => {
        showMessages();
        drawMany(() => { for (const e of entries) { if (e.role !== 'system') addMessage(e.role, e.content, false, e.meta?.route, filesOf(e.meta), e.meta?.web); } });
      };
    }
  }
  // Leaving an incognito chat drops it, with any answer it was getting.
  const left = currentSessionId;
  if (incognito) {
    if (run && isIncognito(run.sessionId)) stopAnswer();
    setIncognito(false);
    shelf.drop(left);
    forgetFolder(left);
  } else {
    leaveChat();
  }
  currentSessionId = sessionId;
  store.setCurrent(sessionId);
  showWelcome(false);
  draw();
  enterChat(sessionId);
  showFolder(sessionId);
  highlightActiveSession(sessionId);
  toBottom();
  if (fromMemory) saveMessages();
}

function openCtxMenu(e, sessionId, isPinned) {
  ctxTargetSession = sessionId;
  document.getElementById('ctx-pin').textContent = isPinned ? 'Unpin' : 'Pin';
  ctxMenu.style.top  = e.clientY + 'px';
  ctxMenu.style.left = e.clientX + 'px';
  ctxMenu.classList.add('open');
}

document.addEventListener('click', () => ctxMenu.classList.remove('open'));
ctxMenu.addEventListener('click', (e) => e.stopPropagation());

document.getElementById('ctx-pin').addEventListener('click', () => {
  if (!ctxTargetSession) return;
  const pins = getPinned();
  if (pins.has(ctxTargetSession)) pins.delete(ctxTargetSession); else pins.add(ctxTargetSession);
  savePinned(pins);
  ctxMenu.classList.remove('open');
  loadSidebar();
});

document.getElementById('ctx-rename').addEventListener('click', () => {
  ctxMenu.classList.remove('open');
  if (!ctxTargetSession) return;
  const titles = getTitles();
  const item = historyList.querySelector(`.history-item[data-session-id="${ctxTargetSession}"]`);
  const current = titles[ctxTargetSession] || item?.querySelector('.history-item-title')?.textContent || '';
  const inp = document.getElementById('rename-input');
  inp.value = current;
  document.getElementById('rename-modal').classList.add('open');
  setTimeout(() => { inp.focus(); inp.select(); }, 50);
});

document.getElementById('rename-cancel').addEventListener('click', () => {
  document.getElementById('rename-modal').classList.remove('open');
  ctxTargetSession = null;
});

document.getElementById('rename-save').addEventListener('click', () => {
  const newTitle = document.getElementById('rename-input').value.trim();
  if (newTitle && ctxTargetSession) {
    saveTitle(ctxTargetSession, newTitle);
    const item = historyList.querySelector(`.history-item[data-session-id="${ctxTargetSession}"]`);
    if (item) item.querySelector('.history-item-title').textContent = newTitle;
    updateTitle();
  }
  document.getElementById('rename-modal').classList.remove('open');
  ctxTargetSession = null;
});

document.getElementById('rename-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter')  document.getElementById('rename-save').click();
  if (e.key === 'Escape') document.getElementById('rename-cancel').click();
});

document.getElementById('ctx-delete').addEventListener('click', () => {
  ctxMenu.classList.remove('open');
  deleteModal.classList.add('open');
});

document.getElementById('delete-cancel').addEventListener('click', () => {
  deleteModal.classList.remove('open');
  ctxTargetSession = null;
});

// A chat deleted goes from memory and from what PeerSky keeps of it: its
// messages, draft, name, pin, pictures and audio.
document.getElementById('delete-confirm').addEventListener('click', async () => {
  deleteModal.classList.remove('open');
  const sid = ctxTargetSession;
  ctxTargetSession = null;
  if (!sid) return;
  try { await window.llmMemory?.clear({ sessionId: sid }); } catch {}
  await store.deleteChat(sid);
  shelf.drop(sid);
  if (sid === currentSessionId) startNewSession();
  loadSidebar();
});

newChatBtn.addEventListener('click', () => { startNewSession(); loadSidebar(); promptBox.focus(); });

// On a narrow window, or a page zoomed in, the chats are behind the Chats
// button by the header (index.html): it shows them over the conversation,
// and they go again once a chat is picked, a new one started, or anything
// else is pressed.
const appEl = document.getElementById('app');
const chatsBtn = document.getElementById('chats-btn');
function showChats(on) {
  appEl.classList.toggle('chats-open', on);
  chatsBtn.setAttribute('aria-expanded', String(on));
}
chatsBtn.addEventListener('click', () => showChats(!appEl.classList.contains('chats-open')));
document.getElementById('chats-shade').addEventListener('click', () => showChats(false));
newChatBtn.addEventListener('click', () => showChats(false));
historyList.addEventListener('click', (e) => {
  if (e.target.closest('.history-item') && !e.target.closest('.history-item-dots')) showChats(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && appEl.classList.contains('chats-open')) showChats(false);
});


// The globe: web search on or off. Hidden in a PeerSky without it.
webBtn.hidden = !searchAvailable();
// Voice mode, in a PeerSky with voice.
voiceBtn.hidden = !voiceBridge();
setWeb(web);
webBtn.addEventListener('click', () => setWeb(!web));

// The microphone (dictation.js): what was said goes in the box of the chat
// it was said in, or in that chat's draft when the person went to another.
const dictation = createDictation({
  button: micBtn,
  say,
  where: () => currentSessionId,
  put(words, chat) {
    if (chat !== currentSessionId) {
      const draft = joinWords(shelf.peek(chat)?.draft ?? loadDraft(chat), words);
      shelf.keep(chat, { draft });
      saveDraft(chat, draft);
      return;
    }
    promptBox.value = joinWords(promptBox.value, words);
    promptSize.fit();
    updateSendButton();
    saveDraft(currentSessionId, promptBox.value);
    promptBox.focus();
    promptBox.setSelectionRange(promptBox.value.length, promptBox.value.length);
  }
});

// Resolves once no answer is on its way in this tab.
function whenIdle() {
  return new Promise((resolve) => {
    const started = Date.now();
    const check = () => { if (!run || Date.now() - started > 5000) resolve(); else setTimeout(check, 50); };
    check();
  });
}

// How long an answer written for voice mode waits to be said before it is
// kept anyway.
const VOICE_HOLD_MAX = 20000;

// Words said in voice mode before any of its answer was spoken join the
// question (voice-mode.js): the longer question takes its place, and the
// answer starts over with it, so one answer covers it. False when the last
// question here was not said in voice mode.
function addToQuestion(question) {
  const text = String(question || '').trim().slice(0, 4000);
  const els = [...messagesEl.querySelectorAll('.message')];
  let at = -1;
  els.forEach((m, i) => { if (m.dataset.role === 'user') at = i; });
  const msgEl = els[at];
  if (!text || !msgEl?._voice || (run && run.sessionId !== currentSessionId)) return false;
  setQuestion(msgEl.querySelector('.msg-bubble'), text);
  // Memory keeps the question as it was asked in the end, with the answer
  // that comes now (keepQuestions).
  msgEl._unkept = true;
  if (run) {
    // It starts over when it ends (runInference), and its answer so far goes.
    run.reason = 'restart';
    run.controller.abort();
  } else {
    // Its answer was written but not yet said: it goes, and a new one comes.
    for (const m of els.slice(at + 1)) m.remove();
    saveMessages();
    runInference();
  }
  return true;
}

// Voice mode (voice-mode.js): over the chat, with its questions and
// answers in the chat as typed ones are.
const voiceMode = createVoiceMode({
  root: document.getElementById('chat-panel'),
  voice: voiceBridge,
  send: (text) => send(text, { voice: true }),
  add: addToQuestion,
  stopAnswer: () => stopAnswer(),
  whenIdle,
  setTap: (tap) => { voiceTap = tap; },
  say
});
voiceBtn.addEventListener('click', () => {
  if (dictation.on) dictation.finish();
  stopReading();
  voiceMode.show();
});
// AI turned off: the microphone and the voice stop now. PeerSky ended what
// they had open, and the page shows only its note (ai-off.js), with no End
// button to press.
document.addEventListener('peersky-ai-change', () => {
  if (!isAiOff()) return;
  voiceMode.close();
  stopReading();
  dictation.stop();
});

// The ghost button: a chat that is not saved, and back. It shows in a new,
// empty chat, and stays lit all through an incognito chat, which it leaves
// for a new chat: a chat with messages is kept, or not, as it began. A
// reload or a new chat ends an incognito chat, and the ghost with it.
function updateGhost() {
  incognitoBtn.hidden = !incognito && !!messagesEl.querySelector('.message');
}
new MutationObserver(updateGhost).observe(messagesEl, { childList: true });
updateGhost();

// The tab is named after the chat on screen (tab-title.js): as one opens,
// gets its first question or a new name, or a new chat starts.
function updateTitle() {
  const first = messagesEl.querySelector('.message[data-role="user"]');
  showChatTitle(chatTitle({
    name: getTitles()[currentSessionId],
    question: first ? bubbleText(first.querySelector('.msg-bubble')) : '',
    file: first?._attached?.[0]?.name,
    incognito: isIncognito(currentSessionId)
  }));
}
new MutationObserver(updateTitle).observe(messagesEl, { childList: true });
incognitoBtn.addEventListener('click', () => {
  startNewSession({ incognito: !incognito });
  loadSidebar();
  promptBox.focus();
});

// Back to the page after Clear memory or Reset P2P Data: the chat shown is
// gone, so a new one starts.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || incognito) return;
  await store.open();
  if (!incognito && !store.current && messagesEl.querySelectorAll('.message').length) {
    startNewSession();
    loadSidebar();
  }
});

window.addEventListener('focus', () => { modelInfoReady = refreshModelInfo(); });
// Leaving or reloading the page stops its answer in PeerSky too.
// Closing or refreshing the page while an answer comes: what is written so
// far is sent to be kept first, then it is stopped.
window.addEventListener('pagehide', () => {
  if (!run) return;
  try {
    if (run.sessionId === currentSessionId) saveMessages();
    else saveAnswerTo(run.sessionId, run.msgEl);
  } catch {}
  run.controller.abort();
});

// While an answer comes, the button stops it, unless there is something new
// to send: that goes as soon as it can (queue.js).
sendBtn.addEventListener('click', () => {
  if (run && !hasInput()) stopAnswer(); else send();
});

promptBox.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
});
promptBox.addEventListener('input', () => {
  promptSize.fit();
  updateSendButton();
  saveDraft(currentSessionId, promptBox.value);
});
// Pictures and files pasted into the message box are attached.
promptBox.addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (!files.length) return;
  e.preventDefault();
  addFiles(files);
});

attachBtn.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const files = [...fileInput.files];
  fileInput.value = '';
  addFiles(files);
});


// Search chats finds the words in a chat's title or in any of its messages,
// from LLM memory, where the chats are kept.
let historyQuery = 0;
document.getElementById('history-search').addEventListener('input', async () => {
  const q = document.getElementById('history-search').value.trim().toLowerCase().slice(0, 200);
  const mine = ++historyQuery;
  let inside = new Set();
  if (q.length >= 2 && window.llmMemory?.list) {
    try {
      const found = await window.llmMemory.list({ appId: APP_ID, search: q });
      inside = new Set((Array.isArray(found) ? found : []).map(e => e?.sessionId));
    } catch {}
  }
  // A later key press has its own search.
  if (mine !== historyQuery) return;
  let shown = 0;
  const items = historyList.querySelectorAll('.history-item');
  for (const item of items) {
    const title = item.querySelector('.history-item-title')?.textContent.toLowerCase() || '';
    const hide = q && !title.includes(q) && !inside.has(item.dataset.sessionId);
    item.style.display = hide ? 'none' : '';
    if (!hide) shown++;
  }
  // Nothing found: said so, in place of an empty list.
  let none = historyList.querySelector('.history-none');
  if (q && items.length && !shown) {
    if (!none) {
      none = document.createElement('div');
      none.className = 'history-empty history-none';
      historyList.appendChild(none);
    }
    none.textContent = 'No chats match.';
  } else {
    none?.remove();
  }
});

function resolveCssColor(cssVar, prop = 'background-color') {
  const d = document.createElement('div');
  d.style.cssText = `position:absolute;top:-9999px;left:-9999px;${prop === 'background-color' ? 'background' : 'color'}:var(${cssVar})`;
  document.body.appendChild(d);
  const val = getComputedStyle(d)[prop === 'background-color' ? 'backgroundColor' : 'color'];
  d.remove();
  return val || '';
}

function buildPrintHtml(title) {
  const chatBg    = resolveCssColor('--chat-bg');
  const msgOther  = resolveCssColor('--msg-other');
  const msgSelf   = resolveCssColor('--msg-self');
  const textClr   = resolveCssColor('--text', 'color');
  const mutedClr  = resolveCssColor('--muted', 'color');
  const borderClr = resolveCssColor('--border');

  const esc = s => String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // An answer prints as drawn. Its nodes were built from text (markdown.js),
  // so their HTML holds no markup a model wrote.
  const msgs = [...messagesEl.querySelectorAll('.message')].map(m => {
    const isUser = m.dataset.role === 'user';
    const bubble = m.querySelector('.msg-bubble');
    let body = esc(bubbleText(bubble));
    // A question's files, by name: their contents are not part of the chat.
    if (m._attached?.length) body = `<div class="files">${esc('Files: ' + m._attached.map(f => f.name).join(', '))}</div>` + body;
    if (bubble.classList.contains('md')) {
      const copy = bubble.cloneNode(true);
      copy.querySelectorAll('.md-code-copy').forEach(b => b.remove());
      body = copy.innerHTML;
    }
    // An answer from the web: its note above it, and its sources after it,
    // each a link with its site.
    const note = !isUser && m._webNote ? `<div class="note">${esc(webNote(m._webNote))}</div>` : '';
    const sources = !isUser && bubble._sources?.length
      ? `<div class="sources"><div class="sources-title">Sources</div><ol>${bubble._sources.map(s =>
        `<li value="${s.n}"><a href="${esc(s.url)}">${esc(s.title)}</a> <span class="host">${esc(s.host)}</span></li>`).join('')}</ol></div>`
      : '';
    // An answer's line as the chat shows it: the model and where it ran.
    const role = isUser ? 'You' : m.querySelector('.msg-role')?.textContent || '';
    return `<div class="msg ${isUser ? 'user' : 'assistant'}">
  ${role ? `<div class="role">${esc(role)}</div>` : ''}
  ${note}<div class="bubble${bubble.classList.contains('md') ? ' md' : ''}">${body}</div>${sources}
</div>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<style>
@page { margin: 1.5cm 1.5cm 2.5cm; size: A4; }
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: system-ui, -apple-system, sans-serif;
  background: ${chatBg}; color: ${textClr};
  padding: 1.5rem; line-height: 1.5;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
h1.doc-title {
  font-size: 1.1rem; font-weight: 600; margin-bottom: 1.5rem;
  padding-bottom: 0.5rem; border-bottom: 1px solid ${borderClr};
}
.msg {
  display: flex; flex-direction: column;
  max-width: 72%; margin-bottom: 1rem; break-inside: avoid;
}
.msg.user { align-items: flex-end; margin-left: 28%; }
.msg.assistant { align-items: flex-start; }
.role { font-size: 0.7rem; font-weight: 600; color: ${mutedClr}; margin-bottom: 3px; }
.bubble {
  padding: 0.55rem 0.85rem; border-radius: 16px;
  font-size: 0.9rem; white-space: pre-wrap; word-break: break-word; max-width: 100%;
}
.msg.user .bubble { background: ${msgSelf}; color: ${textClr}; border-top-right-radius: 4px; }
.files { font-size: 0.78rem; color: ${mutedClr}; margin-bottom: 0.25rem; }
.note { font-size: 0.75rem; color: ${mutedClr}; margin-bottom: 0.25rem; }
.md a.cite { font-size: 0.72em; vertical-align: super; text-decoration: none; padding: 0 0.15em; }
.sources { font-size: 0.75rem; color: ${mutedClr}; margin-top: 0.35rem; }
.sources-title { font-weight: 600; margin-bottom: 0.15rem; }
.sources ol { padding-left: 1.4em; }
.sources a { color: ${textClr}; }
.sources .host { color: ${mutedClr}; }
.msg.assistant .bubble { background: ${msgOther}; color: ${textClr}; border-top-left-radius: 4px; }
.bubble.md { white-space: normal; }
.bubble.md > :first-child { margin-top: 0; }
.bubble.md > :last-child { margin-bottom: 0; }
.md p, .md ul, .md ol, .md blockquote, .md .md-code, .md .md-table, .md .md-math-block { margin: 0.45em 0; }
.md h1, .md h2, .md h3, .md h4, .md h5, .md h6 { margin: 0.6em 0 0.3em; line-height: 1.3; }
.md h1 { font-size: 1.2em; } .md h2 { font-size: 1.12em; } .md h3 { font-size: 1.05em; } .md h4, .md h5, .md h6 { font-size: 1em; }
.md ul, .md ol { padding-left: 1.4em; }
.md .md-tight-text { display: block; }
.md li.md-task { list-style: none; margin-left: -1.2em; }
.md .md-check { margin-right: 0.4em; }
.md li.md-task > .md-check + .md-tight-text, .md li.md-task > .md-check + p { display: inline; }
.md blockquote { padding-left: 0.8em; border-left: 3px solid ${borderClr}; color: ${mutedClr}; }
.md hr { border: 0; border-top: 1px solid ${borderClr}; margin: 0.8em 0; }
.md code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.86em; }
.md .md-inline-code { padding: 0.1em 0.3em; border-radius: 4px; border: 1px solid ${borderClr}; }
.md .md-code { border: 1px solid ${borderClr}; border-radius: 8px; overflow: hidden; break-inside: avoid; }
.md .md-code-head { padding: 0.25em 0.7em; font-size: 0.72em; color: ${mutedClr}; border-bottom: 1px solid ${borderClr}; }
.md .md-code pre { margin: 0; padding: 0.6em 0.8em; white-space: pre-wrap; word-break: break-word; }
.md .md-table table { border-collapse: collapse; font-size: 0.9em; }
.md th, .md td { border: 1px solid ${borderClr}; padding: 0.3em 0.6em; text-align: left; vertical-align: top; }
.md .md-math { font-family: 'Cambria Math', 'STIX Two Math', 'Times New Roman', serif; }
.md .md-math-block { display: block; text-align: center; }
.md .md-frac { display: inline-flex; flex-direction: column; vertical-align: middle; text-align: center; font-size: 0.9em; }
.md .md-frac-num { border-bottom: 1px solid currentColor; padding: 0 0.2em; }
.md .md-frac-plain .md-frac-num { border-bottom: 0; }
.md .md-sqrt-body { border-top: 1px solid currentColor; }
.md .md-math-box { border: 1px solid currentColor; padding: 0 0.3em; }
.md sup, .md sub { font-size: 0.72em; line-height: 0; }
.md .md-subsup { display: inline-flex; flex-direction: column; vertical-align: middle; font-size: 0.7em; line-height: 1.15; }
.md a { color: inherit; }
.print-footer {
  position: fixed; bottom: 0; left: 0; right: 0;
  text-align: center; font-size: 8pt; color: ${mutedClr};
  padding: 6px; border-top: 1px solid ${borderClr}; background: ${chatBg};
}
</style>
</head>
<body>
<h1 class="doc-title">${esc(title)}</h1>
${msgs}
<div class="print-footer">Created by PeerSky AI &middot; peersky://ai-chat</div>
</body>
</html>`;
}

document.getElementById('pdf-btn').addEventListener('click', async () => {
  const rawTitle = getTitles()[currentSessionId]
    || historyList.querySelector('.history-item.active .history-item-title')?.textContent
    || 'AI Chat';
  const sessionTitle = rawTitle.replace(/^\u{1F4CC}\s*/u, '').trim() || 'AI Chat';
  const html = buildPrintHtml(sessionTitle);
  // "Is it open today?" is "Is it open today.pdf": no mark left at the end
  // to double the dot or to hide the file.
  const fileName = (sessionTitle.replace(/[^\p{L}\p{N}\s._-]/gu, '').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '') || 'AI Chat') + '.pdf';

  if (window.peersky?.printToPdf) {
    // An export that made no PDF did nothing the person could see. They are
    // told why now, a call that fails outright included.
    let result;
    try {
      result = await window.peersky.printToPdf(html, fileName);
    } catch {
      result = { error: 'failed' };
    }
    const problem = pdfExportProblem(result);
    if (problem) say(problem, { long: true });
    return;
  }
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const pw = window.open(url, '_blank');
  if (pw) {
    pw.addEventListener('load', () => {
      setTimeout(() => {
        pw.addEventListener('afterprint', () => { URL.revokeObjectURL(url); pw.close(); });
        pw.focus(); pw.print();
      }, 200);
    });
  }
});

// Files dragged in from anywhere on the page.
function hasFiles(e) {
  return [...(e.dataTransfer?.types || [])].includes('Files');
}

let dragCtr = 0;
document.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragCtr++; dropOverlay.classList.add('visible');
});
document.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragCtr--;
  if (dragCtr <= 0) { dragCtr = 0; dropOverlay.classList.remove('visible'); }
});
document.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});
document.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragCtr = 0; dropOverlay.classList.remove('visible');
  const files = [];
  const folders = [];
  for (const item of [...(e.dataTransfer.items || [])]) {
    if (item.kind !== 'file') continue;
    const entry = item.webkitGetAsEntry?.();
    const file = item.getAsFile();
    if (entry?.isDirectory) folders.push(entry.name || file?.name || 'folder');
    else if (file) files.push(file);
  }
  if (!files.length && !folders.length) files.push(...(e.dataTransfer.files || []));
  addFiles(files, folders);
});

/**
 * Attaches files: each is read in turn, and any that cannot go are named
 * above the message box. There is no limit on how many; each file has a
 * size limit, and so has all that waits here together.
 * @param {File[]} list
 * @param {string[]} [folders] Folders dropped in, which are not read.
 */
// The files waiting in a chat's message box: the one shown, or one on the
// shelf.
function filesFor(sid) {
  return sid === currentSessionId ? pending : shelf.files(sid);
}

function setFilesFor(sid, list) {
  if (sid === currentSessionId) pending = list;
  else shelf.keep(sid, { files: list });
}

function addFiles(list, folders = []) {
  const files = [...list].filter(Boolean);
  if (!files.length && !folders.length) return;
  // A new batch: the last batch's problems were said already.
  if (!pending.some(f => f.status === 'reading')) problems = [];
  for (const name of folders) problems.push(new FileProblem(cleanName(name), 'folder'));
  for (const file of files) {
    const entry = { id: ++fileSeq, name: cleanName(file.name), kind: 'file', size: Number(file.size) || 0, status: 'reading', items: [], file, sid: currentSessionId };
    pending.push(entry);
    reading = reading.then(() => readEntry(entry)).catch(() => {});
  }
  drawChips();
  reportProblems();
  updateSendButton();
}

function heldText(list = pending) {
  return list.reduce((n, f) => n + f.items.reduce((m, i) => m + (i.text ? i.text.length : 0), 0), 0);
}

function heldPictures(list = pending) {
  return list.reduce((n, f) => n + f.items.reduce((m, i) => m + (i.dataUrl ? i.dataUrl.length : 0), 0), 0);
}

// A file is read for the chat it was attached in, shown or not.
async function readEntry(entry) {
  if (!filesFor(entry.sid).includes(entry)) return;
  try {
    // Whether the model reads pictures is known first.
    await modelInfoReady;
    const { kind, items } = await readFile(entry.file, { vision: visionSupported });
    const thumb = kind === 'image' ? await thumbOf(items[0]).catch(() => '') : '';
    const list = filesFor(entry.sid);
    if (!list.includes(entry)) return;
    const text = items.reduce((n, i) => n + (i.text ? i.text.length : 0), 0);
    const pictures = items.reduce((n, i) => n + (i.dataUrl ? i.dataUrl.length : 0), 0);
    if (heldText(list) + text > MAX_HELD_TEXT || heldPictures(list) + pictures > MAX_HELD_PICTURE_BYTES) throw new FileProblem(entry.name, 'full');
    Object.assign(entry, { kind, items, thumb, status: 'ready', file: null });
  } catch (err) {
    setFilesFor(entry.sid, filesFor(entry.sid).filter(f => f !== entry));
    if (entry.sid === currentSessionId) problems.push(err instanceof FileProblem ? err : new FileProblem(entry.name, 'unreadable'));
  }
  if (entry.sid !== currentSessionId) return;
  drawChips();
  reportProblems();
  updateSendButton();
}

function reportProblems() {
  if (problems.length) say(problemLines(problems, nameList).join('\n'), { long: true });
}

// A picture's small copy, or the picture itself while this tab has it.
function previewOf(file) {
  return file.thumb || (file.kind === 'image' && file.items?.[0]?.dataUrl) || '';
}

// A file as a small preview, a button that opens it bigger (file-view.js):
// a picture as its small copy, another file as an icon for its kind with
// its name, kind and size. onRemove: in the message box, a way to take it out.
function fileChip(file, onRemove = null) {
  const chip = document.createElement('span');
  const thumb = previewOf(file);
  chip.className = 'file-preview' + (thumb ? ' picture' : '');
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'file-preview-open';
  open.title = file.name;
  open.setAttribute('aria-label', `Open ${file.name}`);
  open.disabled = file.status === 'reading';
  open.addEventListener('click', () => openFileView(file, open));
  if (thumb) {
    const img = document.createElement('img');
    img.src = thumb;
    img.alt = '';
    open.appendChild(img);
  } else {
    const type = document.createElement('span');
    type.className = 'file-preview-type';
    const icon = document.createElement('span');
    icon.className = 'icon';
    const svg = file.kind === 'image' ? 'image' : file.kind === 'pdf' ? 'filetype-pdf' : 'file-text';
    icon.style.setProperty('--icon', `url(./assets/svg/${svg}.svg)`);
    type.appendChild(icon);
    const words = document.createElement('span');
    words.className = 'file-preview-words';
    const name = document.createElement('span');
    name.className = 'file-preview-name';
    name.textContent = file.name;
    const meta = document.createElement('span');
    meta.className = 'file-preview-meta';
    meta.textContent = file.status === 'reading' ? 'Reading…' : [typeText(file.name, file.kind), sizeText(file.size)].filter(Boolean).join(' · ');
    words.append(name, meta);
    open.append(type, words);
  }
  chip.appendChild(open);
  if (onRemove) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'file-chip-remove';
    remove.setAttribute('aria-label', `Remove ${file.name}`);
    remove.title = 'Remove';
    const x = document.createElement('span');
    x.className = 'icon';
    x.style.setProperty('--icon', 'url(./assets/svg/x.svg)');
    remove.appendChild(x);
    remove.addEventListener('click', onRemove);
    chip.appendChild(remove);
  }
  return chip;
}

function drawChips() {
  attachList.replaceChildren(...pending.map(file => fileChip(file, () => {
    pending = pending.filter(f => f !== file);
    drawChips();
    updateSendButton();
    promptBox.focus();
  })));
  attachList.hidden = pending.length === 0;
}

// A tab restored in the background has no width yet: measured then, the
// message box came out 160 pixels tall, and stayed so until a reload. It is
// not measured while it has no width (growingBox), and is measured again
// whenever its width changes (the tab comes into view, the window or the
// chat list changes size).
let promptWidth = 0;
if (typeof ResizeObserver === 'function') {
  new ResizeObserver(() => {
    const width = promptBox.clientWidth;
    if (width === promptWidth) return;
    promptWidth = width;
    promptSize.fit();
  }).observe(promptBox);
}

function hasInput() {
  return !!promptBox.value.trim() || pending.length > 0;
}

// A question goes now, or, while an answer comes in this chat, starts it
// over (the model has not begun writing) or waits for it (queue.js).
// Suggestions on the new-chat screen pass their own words.
// voice: said in voice mode, where the answer is read aloud.
async function send(given, { voice = false } = {}) {
  const fromBox = typeof given !== 'string';
  if (sending) return;
  if (!(fromBox ? hasInput() : given.trim())) return;
  if (run && run.sessionId !== currentSessionId) {
    say('An answer is still coming in another chat. Wait for it, or stop it there.');
    return;
  }
  sending = true;
  const chat = currentSessionId;
  try {
    // A folder named in it: PeerSky asks the person first, in its own
    // dialog, while their click or key press still counts.
    const offered = await offerFolder(fromBox ? promptBox.value : given, chat);
    if (currentSessionId !== chat) return;
    // Files still being read go with it once they are. A chat left
    // meanwhile keeps its message and files in its own box (leaveChat).
    if (pending.some(f => f.status === 'reading')) {
      sendBtn.classList.add('waiting');
      await reading;
      sendBtn.classList.remove('waiting');
      if (currentSessionId !== chat) return;
    }
    const text = (fromBox ? promptBox.value : given).trim();
    const files = pending.filter(f => f.status === 'ready');
    if (!text && !files.length) return;
    if (run && run.sessionId !== currentSessionId) return;
    if (fromBox) {
      promptBox.value = '';
      promptSize.set(false);
      saveDraft(chat, '');
    }
    pending = [];
    drawChips();
    showWelcome(false);

    // A picture's copy is kept with the chat (keepSent), by this id.
    const attached = files.map(f => ({ name: f.name, kind: f.kind, size: f.size, thumb: f.thumb, media: f.kind === 'image' && !isIncognito(chat) ? mediaId() : undefined }));
    toBottom();
    const msgEl = addMessage('user', text, false, null, attached);
    // What was read of each, for the bigger view while this tab is open.
    msgEl._attached?.forEach((f, i) => { f.items = files[i].items; });
    keepSent(files, msgEl._attached || []);
    msgEl._voice = voice === true;
    // A folder it named that could not be used, for a save ask's answer.
    msgEl._folder = offered && !offered.ok ? offered : null;
    // Each part read knows its file (att), to say which files went.
    files.forEach((f, i) => f.items.forEach(item => { item.att = i; }));
    msgEl._files = files.flatMap(f => f.items);
    // Memory keeps it with its answer, once one comes (keepQuestions): a
    // question nothing answered, as with no model yet, is not kept.
    msgEl._unkept = true;
    const sessionId = currentSessionId;
    const action = whenSent(run ? run.phase : null);
    if (action === 'queue') {
      markQueued(msgEl, true);
      queued.push(msgEl);
    }
    saveMessages();
    if (action === 'restart') {
      // The model had not begun its answer: it starts over with this too.
      run.reason = 'restart';
      run.controller.abort();
    } else if (action === 'send') {
      runInference();
    }
  } finally {
    sending = false;
    sendBtn.classList.remove('waiting');
    updateSendButton();
  }
}

// Each picture's copy at the size models read, kept with the chat (media.js
// 'sent'), so a follow-up sends it again once the chat is opened again or
// PeerSky starts again (picturesBack).
function keepSent(files, attached) {
  files.forEach((f, i) => {
    const id = attached[i]?.media;
    if (!id || !f.items[0]?.dataUrl) return;
    keptCopy(f.items[0]).then(c => putMedia({ id, kind: 'sent', width: c.width, height: c.height }, c.bytes, 'image/jpeg')).catch(() => {});
  });
}

// The pictures of the chat's questions this tab no longer has, as the chat
// was opened again or PeerSky started again: the question's own and the
// earlier ones a follow-up sends again (picturesAgain), from the copy kept
// with the chat, else the small copy it shows.
async function picturesBack(els) {
  let lastAnswer = -1;
  els.forEach((m, i) => { if (m.dataset.role === 'assistant') lastAnswer = i; });
  const asked = els.filter(m => m.dataset.role === 'user' && m._attached?.length);
  const again = picturesAgain(asked.filter(m => els.indexOf(m) < lastAnswer).map(m => m._attached));
  for (const m of asked) {
    const fresh = els.indexOf(m) > lastAnswer;
    for (const [n, a] of m._attached.entries()) {
      if (a.kind !== 'image' || !(fresh || again.has(a)) || m._files?.some(i => i.att === n)) continue;
      const got = a.media ? await getMedia(a.media).catch(() => null) : null;
      const source = got?.kind === 'sent' ? got.blob : a.thumb;
      const item = source ? await keptPicture(a.name, source).catch(() => null) : null;
      if (item) m._files = [...(m._files || []), { ...item, att: n }];
    }
  }
}

// A message sent while the answer was being written, until its turn.
function markQueued(msgEl, on) {
  msgEl.classList.toggle('queued', on);
  const role = msgEl.querySelector('.msg-role');
  if (role) role.textContent = on ? 'You · Queued' : 'You';
}

// webReason: why a web search had nothing to read, for the note above an
// answer (web.js webNote).
// extra: { media, stopped }, a picture or audio file the answer carries
// and whether it was stopped for repeating itself.
function addMessage(role, content, save = true, route = null, attached = null, webReason = null, extra = {}) {
  // Chats kept before stopped answers had a note of their own: the words
  // that stood in for the answer become the note.
  if (role === 'assistant' && /^(?:\u26A0\uFE0F? Stopped|\u2715 Cancelled)$/.test(content || '')) {
    content = '';
    extra = { ...extra, stopped: 'stop' };
  }
  const div = document.createElement('div');
  div.className = 'message ' + (role === 'user' ? 'msg-user' : 'msg-assistant');
  div.dataset.role = role;

  const roleEl = document.createElement('div');
  roleEl.className = 'msg-role';
  if (role === 'user') roleEl.textContent = 'You';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  if (content) setBubble(bubble, content, role === 'assistant');

  // The files a question went with, each a small preview: pictures first.
  let filesEl = null;
  const files = cleanAttached(attached);
  if (role === 'user' && files.length) {
    div._attached = files;
    filesEl = document.createElement('div');
    const pictures = files.filter(f => f.thumb);
    filesEl.className = 'msg-files' + (pictures.length > 3 ? ' many' : '');
    for (const f of [...pictures, ...files.filter(f => !f.thumb)]) filesEl.appendChild(fileChip(f));
  }

  const actions = document.createElement('div');
  actions.className = 'msg-actions';

  actions.appendChild(copyButton(() => bubbleText(bubble)));

  let editArea = null;
  if (role === 'user') {
    const edit = editAction(() => bubbleText(bubble), (newContent) => {
      if (!newContent && !div._files?.length) return;
      // One answer at a time: a second would take over Stop from the first.
      if (run) { say('Wait for the answer, or stop it, before you edit.'); return; }
      const msgs = [...messagesEl.querySelectorAll('.message')];
      const after = msgs.slice(msgs.indexOf(div) + 1);
      // The message as it was, and all that came after it, stay as a
      // version of it, out of memory: the new words are kept with their answer.
      div._versions = withEdit(div._versions, shownVersion(div, after));
      forgetMessages([div, ...after]);
      div._unkept = true;
      div._ts = null;
      setQuestion(bubble, newContent);
      edit.close();
      after.forEach(m => m.remove());
      drawVersions(div);
      runInference();
    });
    actions.appendChild(edit.button);
    editArea = edit.area;
  } else {
    const retryBtn = retryButton(() => {
      if (run) { say('Wait for the answer, or stop it, before you retry.'); return; }
      const allMsgs = [...messagesEl.querySelectorAll('.message')];
      const after = allMsgs.slice(allMsgs.indexOf(div) + 1);
      // Messages sent after it that got no answer stay, and the new answer
      // is theirs too. The answer Retry replaces, and anything else after
      // it, leave memory too.
      const waiting = after.some(m => roleOf(m) === 'assistant') ? [] : after.filter(m => m.dataset.role === 'user');
      const gone = [div, ...after.filter(m => !waiting.includes(m))];
      forgetMessages(gone);
      gone.forEach(m => m.remove());
      runInference();
    });
    actions.appendChild(retryBtn);
    div._retry = () => retryBtn.click();
    // Reads the answer aloud with the voice from Settings, or stops.
    actions.appendChild(readAloudButton(div, () => {
      const text = splitSources(bubbleText(bubble)).answer.trim();
      return isNotice(text) ? '' : text;
    }, say));
  }

  div.append(roleEl, ...(filesEl ? [filesEl] : []), bubble, actions, ...(editArea ? [editArea] : []));
  // A question that is only files shows no empty bubble. A long one shows
  // its first lines and Read more; an answer is never folded.
  if (role === 'user' && !content && filesEl) bubble.hidden = true;
  if (role === 'user') foldLong(bubble, content);
  if (role === 'user' && extra?.unkept === true) div._unkept = true;
  if (typeof extra?.ts === 'string') div._ts = extra.ts.slice(0, 40);
  if (role === 'user' && extra?.versions) {
    div._versions = cleanVersions(extra.versions);
    drawVersions(div);
  }
  if (role === 'assistant') {
    setMessageRoute(div, cleanRoute(route));
    // Drawn before it was in the message: its sources go under it now.
    showSources(bubble, bubble._sources || []);
    if (typeof webReason === 'string') setWebNote(div, webReason);
    if (Array.isArray(extra?.memoryFrom)) setMemoryNote(div, extra.memoryFrom.map(n => String(n).slice(0, 40)));
    if (extra?.own === true) div._own = true;
    // A saved error keeps its button. An answer that only starts with the
    // same words gets none: errors are saved behind the warning sign.
    const saved = /^⚠️? /.test(content || '');
    if (saved && needsSettings(content.replace(/^⚠️? /, ''))) addSettingsLink(div);
    const media = cleanMedia(extra?.media);
    if (media) showMedia(div, media);
    if (extra?.stopped === 'repeat' || extra?.stopped === 'stop') setStopped(div, extra.stopped);
    if (extra?.map) showKeptMap(div, extra.map);
    if (Array.isArray(extra?.steps) && extra.steps.length) {
      drawFolderSteps(div, extra.steps);
      endFolder(div);
    }
    if (content && !saved) showSiteOf(div, content, extra?.site);
  }
  messagesEl.appendChild(div);
  followDown();
  if (save) saveMessages();
  return div;
}

// The version of an edited question on screen, to keep: its words, when
// memory got it, and the messages after it.
function shownVersion(div, after) {
  const version = { content: bubbleText(div.querySelector('.msg-bubble')), after: after.map(messageRecord) };
  if (div._ts) version.ts = div._ts;
  return version;
}

// "‹ 2/3 ›" under a question the person edited: which version is on screen.
function drawVersions(div) {
  let nav = div.querySelector(':scope > .msg-versions');
  const versions = div._versions;
  if (!versions) {
    nav?.remove();
    return;
  }
  if (!nav) {
    nav = document.createElement('div');
    nav.className = 'msg-versions';
    const back = actionButton('./assets/svg/chevron-left.svg', 'Previous version');
    const text = document.createElement('span');
    text.className = 'msg-versions-text';
    const next = actionButton('./assets/svg/chevron-right.svg', 'Next version');
    back.addEventListener('click', () => showVersion(div, div._versions.at - 1));
    next.addEventListener('click', () => showVersion(div, div._versions.at + 1));
    nav.append(back, text, next);
    div.querySelector(':scope > .msg-actions').before(nav);
  }
  const [back, text, next] = nav.children;
  text.textContent = versionText(versions);
  back.disabled = versions.at === 0;
  next.disabled = versions.at === versions.list.length - 1;
}

// Another version of an edited question on screen, with the chat that came
// after it. Memory then has the versions on screen only.
async function showVersion(div, to) {
  if (run) { say('Wait for the answer, or stop it, before you switch versions.'); return; }
  const sessionId = currentSessionId;
  const msgs = [...messagesEl.querySelectorAll('.message')];
  const after = msgs.slice(msgs.indexOf(div) + 1);
  const turn = switched(div._versions, to, shownVersion(div, after));
  if (!turn) return;
  const forgotten = forgetMessages([div, ...after]);
  after.forEach(m => m.remove());
  div._versions = turn.versions;
  div._ts = turn.next.ts || null;
  div._unkept = true;
  setQuestion(div.querySelector('.msg-bubble'), turn.next.content);
  drawVersions(div);
  const drawn = turn.next.after.map(m => addMessage(m.role, m.content, false, m.route, m.files, m.web, m));
  saveMessages();
  div.querySelector(':scope > .msg-versions button:not(:disabled)')?.focus();
  await forgotten;
  if (await rememberChat([div, ...drawn], sessionId) && sessionId === currentSessionId) saveMessages();
}

// The questions and answers of a chat put back on screen go to memory, as
// they did when they were answered, at their own time. True when any went.
async function rememberChat(els, sessionId) {
  if (!memoryEnabled || !window.llmMemory || isIncognito(sessionId)) return false;
  let asked = [];
  let kept = false;
  for (const m of els) {
    if (m.dataset.role === 'user') {
      asked.push(m);
      continue;
    }
    const text = bubbleText(m.querySelector('.msg-bubble'));
    if (!isAnswer(text)) continue;
    const ts = m._ts || new Date().toISOString();
    for (const q of asked) {
      await saveToMemory('user', bubbleText(q.querySelector('.msg-bubble')), sessionId, { files: (q._attached || []).map(f => f.name), ts: q._ts || ts });
      q._unkept = false;
    }
    asked = [];
    await saveToMemory('assistant', text, sessionId, { model: String(m._media?.model || m._route?.model || '').slice(0, 128), route: m._route || null, web: m._webNote || null, ts });
    kept = true;
  }
  return kept;
}

// The line above an answer, as PeerSky on the phone shows it: the model,
// then where it ran, when PeerSky said, "Qwen3.5 4B \u00B7 On Studio"
// (route.js answerLine). None before then.
function setMessageRoute(div, route) {
  div._route = route || null;
  const roleEl = div.querySelector('.msg-role');
  roleEl.textContent = answerLine(route);
  roleEl.hidden = !roleEl.textContent;
  const names = route ? stageNames(route) : '';
  roleEl.title = names ? 'Split across ' + names : '';
  setContinued(div, route?.continued || []);
  setSplit(div, route ? splitText(route) : '');
}

// A short note under a split answer: the layers each device ran and its
// part of the model, kept with the chat.
function setSplit(div, text) {
  let note = div.querySelector('.msg-split');
  if (!text) {
    note?.remove();
    return;
  }
  if (!note) {
    note = document.createElement('div');
    note.className = 'msg-split';
    div.querySelector('.msg-bubble').after(note);
  }
  note.textContent = text;
}

// A short note under an answer that another device carried on because the
// one running it stopped, as the phone says it: "Continued on Laptop", the
// device that carried it on last.
function setContinued(div, names) {
  let note = div.querySelector('.msg-note');
  if (!names.length) {
    note?.remove();
    return;
  }
  if (!note) {
    note = document.createElement('div');
    note.className = 'msg-note';
    div.querySelector('.msg-bubble').after(note);
  }
  note.textContent = 'Continued on ' + (names[names.length - 1] || 'another device');
}

// The send button: Stop while an answer comes and there is nothing new to
// send, else Send.
function updateSendButton() {
  const stop = !!run && !hasInput();
  sendBtn.classList.toggle('busy', stop);
  sendIcon.src = stop ? './assets/svg/x.svg' : './assets/svg/arrow-up.svg';
  sendBtn.setAttribute('aria-label', stop ? 'Stop' : 'Send');
  sendBtn.title = stop ? 'Stop' : 'Send (Enter)';
}

// Stop ends the answer where it is. Messages that waited for the next one
// stay in the chat, unanswered.
function stopAnswer() {
  if (!run) return;
  run.reason = 'stop';
  for (const m of queued) markQueued(m, false);
  queued = [];
  run.controller.abort();
}

// The memory that bears on the question (memory.js): only that goes with
// it, never every recent entry, which a small model took for the subject.
// With the person's other devices sharing their memory with this computer,
// what they remember about the question is picked from too, each line
// marked with its device. Gives { text, devices }: devices, the other
// devices whose memory it used.
// onAsking: the other devices are being asked, for the Thinking line.
async function buildMemoryContext(sessionId, contextTokens = 8192, question = '', onAsking = () => {}) {
  const none = { text: '', devices: [] };
  // An incognito chat reads no memory, here or on other devices.
  if (!memoryEnabled || !window.llmMemory || isIncognito(sessionId)) return none;
  try {
    const [recent, shared] = await Promise.all([window.llmMemory.list({ limit: MEMORY_LOOKBACK }), fromDevices(question, onAsking)]);
    // A question naming an app (P2PMD, PeerPad) gets that app's newest work
    // too, however many other chats came since (memory.js).
    let merged = Array.isArray(recent) ? recent : [];
    for (const appId of appsAsked(question)) {
      try { merged = withAppEntries(merged, await window.llmMemory.list({ appId, limit: APP_LOOKBACK })); } catch {}
    }
    // One about the pictures made gets the newest of them, however many
    // chats came since (memory.js asksPictures).
    if (asksPictures(question)) {
      try { merged = withAppEntries(merged, await window.llmMemory.list({ appId: APP_ID, search: 'Picture: ', limit: PICTURE_LOOKBACK })); } catch {}
    }
    if (shared.length) merged = withAppEntries(merged, shared);
    // At most a seventh of what the model reads at once: the question, its
    // files, a web search's pages and the answer need the rest.
    const room = Math.floor((Number.isInteger(contextTokens) && contextTokens >= 512 ? contextTokens : 8192) / 7 * 3.5);
    // This chat's own messages go with the question already.
    return memoryContextWith(merged, question, { room, sessionId });
  } catch { return none; }
}

// What the person said of themselves on this computer, for a question that
// asks for all of it (memory.js saidOfSelf). None when memory can't be read.
async function saidByMe(question) {
  try { return saidOfSelf(await window.llmMemory.list({ limit: MEMORY_LOOKBACK }), question); } catch { return []; }
}

// The model a question goes to, with its size: the one picked in the menu,
// or with Automatic the one PeerSky plans for it. null when Automatic names
// none, or with another server than PeerSky's own engine.
function answeringModel(info) {
  if (!modelMenu.builtin) return null;
  if (modelMenu.value) return modelMenu.entry;
  const planned = info?.route?.choice?.model;
  if (!planned || typeof planned !== 'object') return null;
  const listed = typeof planned.id === 'string' && planned.id ? modelMenu.entries.find(e => e.id === planned.id) : null;
  if (listed?.bytes) return listed;
  return Number.isFinite(planned.bytes) && planned.bytes > 0 ? { bytes: planned.bytes } : null;
}

// What the person's other devices remember about the question, from those
// that share their memory with this computer, as entries marked with the
// device. Only a question memory may answer goes to them, and never for
// longer than DEVICES_WAIT.
const DEVICES_WAIT = 3000;
async function fromDevices(question, onAsking = () => {}) {
  if (!window.llmMemory?.fromDevices || !wantsMemory(question)) return [];
  // Said only when PeerSky asks them: with Share memory with my meshes on.
  try { if (await window.llmMemory.devicesOn?.() === true) onAsking(); } catch {}
  const late = new Promise(resolve => setTimeout(() => resolve(null), DEVICES_WAIT));
  const got = await Promise.race([Promise.resolve(window.llmMemory.fromDevices({ question: String(question).slice(0, 500) })).catch(() => null), late]);
  return meshEntries(got?.items);
}

// "From what Studio remembers": above an answer that used another device's
// memory, as the web note is.
function setMemoryNote(msgEl, devices) {
  const names = (Array.isArray(devices) ? devices : []).filter(n => typeof n === 'string' && n).slice(0, 4);
  msgEl._memoryFrom = names.length ? names : null;
  let note = msgEl.querySelector('.memory-note');
  if (!names.length) { note?.remove(); return; }
  if (!note) {
    note = document.createElement('div');
    note.className = 'web-note memory-note';
    msgEl.querySelector('.msg-role').after(note);
  }
  note.textContent = 'From what ' + names.join(' and ') + ' remembers';
}

// What PeerSky says of the model picked, for the Thinking line and which
// files fit. It never holds a question up long: past 2.5 s, what it said last.
async function infoFor() {
  if (!window._llmBridge?.modelInfo) return modelInfo || null;
  const asking = Promise.resolve(window._llmBridge.modelInfo(modelArgs())).catch(() => null);
  const late = new Promise(resolve => setTimeout(() => resolve(undefined), 2500));
  const info = await Promise.race([asking, late]);
  if (info === undefined) return modelInfo || null;
  return info && typeof info === 'object' ? info : null;
}

// "Qwen3.5 9B on Studio": the model and where it runs, after Thinking.
// Automatic says which model it picked, by the name the model menu gives
// it (route.js labelFor).
function runLabel(route, raw = null) {
  return labelFor(route, raw, { picked: pickedName(), entries: modelMenu.entries, builtin: modelMenu.builtin });
}

// The model picked in the menu by name, '' with Automatic.
function pickedName() {
  return modelMenu.builtin ? (modelMenu.value ? modelMenu.entry.name : '') : String(modelInfo?.model || '');
}

const NOTHING_FIT = 'None of the files fit what the model reads at once. Attach fewer or shorter files.';

// When the last answer's first words came, and from which model in the menu:
// whether the model is likely still loaded (start.js slowAfter).
let lastWords = { at: 0, model: '' };

// A picture drawn smaller, or as a JPEG when it is more bytes than its
// share, is kept, so the next question does not draw it again. One that is
// still too many bytes is drawn smaller again, down to the least a model
// reads well.
async function shrunk(item, side, bytes = Infinity) {
  const full = Math.max(item.width, item.height);
  let at = Math.min(side, full);
  if (at === full && item.dataUrl.length <= bytes) return item;
  for (;;) {
    if (item._small?.side !== at) item._small = { side: at, item: await shrinkPicture(item, at) };
    if (item._small.item.dataUrl.length <= bytes || at <= MIN_PICTURE_SIDE) return item._small.item;
    at = Math.max(MIN_PICTURE_SIDE, Math.floor(at * 0.75));
  }
}

/**
 * The messages for a question, with as many files as fit what the model
 * reads at once and what a request may carry (4 MB to another device). The
 * files of the messages since the last answer come first, then the
 * pictures of earlier questions that go again; older files go along while
 * there is room, as they did before. What does not go is named to the
 * model first in the question (unseenNote).
 * @returns {Promise<{ messages: Array<object>, noVision: Map, empty: boolean, missed: number[], files: boolean, lean: boolean }>}
 */
// chat: the answer's own chat's messages, as they were when it started:
// the person may be in another chat by the time this runs.
async function buildRequest(system, info, answerEl, search = false, chat = null, { lean = null, answerTokens = 0 } = {}) {
  // An answer stopped before any words, or PeerSky's own notice (an
  // error), is not part of what the model reads, and answers nothing.
  const all = (chat || [...messagesEl.querySelectorAll('.message')])
    .filter(m => m !== answerEl && !(m.dataset.role === 'assistant' && !isAnswer(bubbleText(m.querySelector('.msg-bubble')))));
  await picturesBack(all);
  let lastAnswer = -1;
  all.forEach((m, i) => { if (m.dataset.role === 'assistant') lastAnswer = i; });
  const fresh = all.slice(lastAnswer + 1).filter(m => m.dataset.role === 'user');
  // The question's own files, and the earlier pictures that go again, come
  // first. When they do not fit beside the whole chat, the chat's oldest
  // messages are left out, then the memory (lean: the system text without
  // it), until they do. A long chat used to keep every old message and
  // leave out the picture just sent, or the one a follow-up was about.
  const firstFresh = all.indexOf(fresh[0]);
  // Earlier questions' pictures go again, the newest few (picturesAgain).
  const answered = all.slice(0, lastAnswer + 1).filter(m => m.dataset.role === 'user' && m._attached?.length);
  const again = picturesAgain(answered.map(m => m._attached));
  const vision = info?.vision === true;
  // Those with a copy to send, and the question's own (not a PDF's pages).
  const pictures = (m) => (m._files || []).filter(i => i.kind === 'image' && m._attached?.[i.att]?.kind === 'image' && (fresh.includes(m) || again.has(m._attached[i.att])));
  // A long chat leaves out its oldest messages, files or not, as the phone
  // does. With the globe on the pages get what is left, never less than a
  // search's least (src/llm/search.js MIN_SOURCE_CHARS). Pictures keep room
  // to be read first (pictureRoom), beside the room kept for pages with
  // files (requestFor).
  const texts = all.map(m => ({ role: m.dataset.role, text: bubbleText(m.querySelector('.msg-bubble')) }));
  const pages = (room) => (!search ? 0 : room ? (search === 'files' ? FILES_WEB_RESERVE : WEB_RESERVE).tokens : MIN_PAGES_TOKENS);
  const from = (room) => firstKept(texts, {
    last: firstFresh < 0 ? all.length - 1 : firstFresh,
    contextTokens: info?.contextTokens,
    usedTokens: textTokens(system) + 8 + pages(room) + room,
    answerTokens
  });
  const most = from(0);
  const start = vision ? from(pictureRoom({ now: fresh.flatMap(pictures), earlier: answered.flatMap(pictures) }, info?.contextTokens)) : most;
  // The earlier ones that can go are wanted: one whose question was left
  // out to make room is missed all the same.
  const wanted = vision ? answered.filter(m => all.indexOf(m) >= most).flatMap(m => pictures(m).map(i => ({ m, att: i.att }))) : [];
  const end = Math.max(start, firstFresh);
  // The first that fits with room for the pictures. When none does, they
  // cannot fit at any size, and the one that leaves out the fewest of the
  // question's files, then of those pictures, goes, with the most of the
  // chat, so the model still has what it said of them.
  let best = null;
  for (const text of lean && lean !== system ? [system, lean] : [system]) {
    const tried = new Map();
    const at = async (skip) => {
      if (!tried.has(skip)) {
        const request = await requestFor(text, info, all.slice(skip), { fresh, search, again, wanted });
        request.lean = text !== system;
        tried.set(skip, request);
      }
      return tried.get(skip);
    };
    for (let skip = start; skip <= end; skip++) {
      const request = await at(skip);
      if (!request.missed[0] && !request.missed[1]) return request;
    }
    for (let skip = most; skip <= end; skip++) {
      const request = await at(skip);
      const [own, earlier] = request.missed;
      if (!best || own < best.missed[0] || (own === best.missed[0] && earlier < best.missed[1])) best = request;
    }
  }
  return best;
}

async function requestFor(system, info, els, { fresh, search, again, wanted }) {
  const vision = info?.vision === true;
  const remote = modelMenu.builtin && mayLeave(cleanRoute(info?.route), info);
  const texts = els.map(m => bubbleText(m.querySelector('.msg-bubble')));
  let lastAnswer = -1;
  els.forEach((m, i) => { if (m.dataset.role === 'assistant') lastAnswer = i; });
  const older = els.slice(0, lastAnswer + 1).filter(m => m._files?.length);
  const earlier = els.slice(0, lastAnswer + 1).filter(m => m.dataset.role === 'user' && m._attached?.length);
  // The question being answered: an earlier file's parts are picked for it
  // too, so a follow-up about another part of a long PDF finds it.
  const asked = fresh.length ? texts[els.indexOf(fresh[fresh.length - 1])] : '';
  // A file read in parts goes as its notes, for a question about all of it.
  const whole = asksWhole(asked);

  let usedTokens = textTokens(system) + 8;
  let usedBytes = utf8Length(system) + 64;
  // A web search adds its pages to the request: room is kept for them, less
  // for a question with files ('files').
  if (search) {
    const reserve = search === 'files' ? FILES_WEB_RESERVE : WEB_RESERVE;
    usedTokens += reserve.tokens;
    usedBytes += reserve.bytes;
  }
  for (const t of texts) {
    usedTokens += textTokens(t) + 8;
    usedBytes += Math.ceil(utf8Length(t) * 1.1) + 32;
  }
  let budget = budgetFor({ contextTokens: info?.contextTokens, usedTokens, remote, usedBytes });
  // What each message sends: its own files, an earlier one's those that go
  // again, and pictures only to a model that reads them.
  const sends = (m) => {
    const items = (fresh.includes(m) ? m._files || [] : (m._files || []).filter(i => i.kind !== 'image' || m._attached?.[i.att]?.kind !== 'image' || again.has(m._attached[i.att]))).map(i => (whole ? withNotes(i) : i));
    return vision ? items : items.filter(i => i.kind !== 'image');
  };
  const isPicture = (i) => i.kind === 'image';
  // Earlier pictures keep the least room a picture takes from the question's
  // own, then share what is left evenly: one drawn large would leave the
  // next none.
  let earlierPictures = older.reduce((n, m) => n + sends(m).filter(isPicture).length, 0);
  const least = pictureTokens(MIN_PICTURE_SIDE, MIN_PICTURE_SIDE);
  const taken = new Map();
  // This question's files that do not go, and why (unseenNote).
  const unseen = [];
  const noVision = new Map();
  for (const m of [...fresh, ...older.slice().reverse()]) {
    const isFresh = fresh.includes(m);
    const lost = isFresh && !vision ? (m._files || []).filter(isPicture) : [];
    if (lost.length) {
      noVision.set(m, lost.map(p => p.name));
      unseen.push(...lost.map(p => ({ name: p.name, why: 'pictures' })));
    }
    let items = sends(m);
    if (!items.length) continue;
    // Many pictures share what the text leaves: each drawn smaller, and as
    // a JPEG past its share of what the request may carry.
    const pictures = items.filter(isPicture).length;
    if (pictures) {
      const textNeed = items.reduce((n, i) => n + (isPicture(i) ? 0 : textTokens(i.text || '')), 0);
      const share = isFresh ? pictures : earlierPictures;
      const room = budget.tokens - textNeed - (isFresh ? earlierPictures * least : 0);
      const bytes = Math.floor(budget.bytes / (share + (isFresh ? earlierPictures : 0)));
      const aspect = (i) => Math.min(i.width, i.height) / Math.max(i.width, i.height, 1);
      items = await Promise.all(items.map(i => (isPicture(i) ? shrunk(i, pictureSide(share, room, aspect(i)), bytes) : i)));
      if (!isFresh) earlierPictures -= pictures;
    }
    // Parts and text are bounded per message (the AI mesh's lib/body.js).
    const own = texts[els.indexOf(m)].length;
    // A long file gives the parts that best match the question.
    const question = [...new Set([asked, texts[els.indexOf(m)]])].join('\n');
    const plan = planFiles(items, { ...budget, parts: MAX_PARTS - 1, text: MAX_MESSAGE_TEXT - own }, { question });
    budget = plan.rest;
    taken.set(m, plan.take);
    if (isFresh) unseen.push(...plan.left.map(name => ({ name, why: 'room' })));
  }

  // Files that do not go: the question says so to the model.
  const last = fresh[fresh.length - 1];
  let note = '';
  const build = () => [
    { role: 'system', content: system },
    ...joinTurns(els.map((m, i) => ({
      role: m.dataset.role,
      content: m.dataset.role === 'user' ? messageContent(texts[i], taken.get(m) || [], m === last ? note : '') : texts[i]
    })))
  ];
  let messages = build();
  // The size is estimated above; past the limit, pictures go, oldest first.
  const cap = remote ? MAX_REMOTE_BYTES : MAX_LOCAL_BYTES;
  for (const m of [...older, ...fresh]) {
    if (utf8Length(JSON.stringify(messages)) <= cap) break;
    const items = taken.get(m) || [];
    const pictures = items.filter(isPicture);
    if (!pictures.length) continue;
    taken.set(m, items.filter(i => !isPicture(i)));
    if (fresh.includes(m)) unseen.push(...pictures.map(p => ({ name: p.name, why: 'room' })));
    messages = build();
  }
  // Files alone, none of which fit: nothing to ask.
  const empty = fresh.length > 0 && fresh.every(m => !texts[els.indexOf(m)].trim() && !(taken.get(m) || []).length);
  // A file or picture, of this question or an earlier one, goes with it.
  const files = [...taken.values()].some(items => items.length > 0);
  const unsent = earlier.flatMap(m => m._attached.filter((a, n) => !(taken.get(m) || []).some(i => i.att === n)));
  note = unseenNote({ now: unseen, earlier: unsent });
  // Files it has parts of: the person has them whole, and is never asked for more.
  const cut = [...taken.values()].flat().filter(i => i.cut === true && i.kind !== 'image').map(i => i.name);
  if (cut.length) note = [note, cutNote(cut)].filter(Boolean).join(' ');
  if (note && last) messages = build();
  // What did not go: the question's own files (whole or in part they go),
  // and the wanted earlier pictures.
  const missed = [
    unseen.filter(u => u.why === 'room').length,
    wanted.filter(w => !(taken.get(w.m) || []).some(i => i.att === w.att && isPicture(i))).length
  ];
  return { messages, noVision, empty, missed, files };
}

// An answer that finished after its chat was left, saved where that chat
// is: the chat as it was kept on the shelf, in its order, messages that
// waited for the next answer included.
function saveAnswerTo(sessionId, msgEl, keptQuestions = false) {
  if (isIncognito(sessionId)) return;
  const kept = shelf.peek(sessionId)?.els;
  if (kept) {
    store.saveChat(sessionId, kept.filter(m => m.dataset.role === 'user' || m._stopped || bubbleText(m.querySelector('.msg-bubble'))).map(messageRecord));
    return;
  }
  // The answer as it is now; the chat's messages may still have to be read.
  const answer = bubbleText(msgEl.querySelector('.msg-bubble')) ? messageRecord(msgEl) : null;
  const finish = (saved) => {
    const records = saved.map(r => ({ ...r }));
    // Its questions went to memory with it; the earlier ones never will.
    if (keptQuestions) for (const r of records) delete r.unkept;
    if (answer) records.push(answer);
    store.saveChat(sessionId, records);
  };
  const cached = store.cached(sessionId);
  if (cached) finish(cached);
  else store.chat(sessionId).then(finish, () => {});
}

// --- Pictures and audio made here, kept in media.js on this computer ---

// A picture or audio file under an answer, from the page's own database.
// One that is gone (an incognito chat, or let go for room) says so.
async function showMedia(msgEl, media, bytes = null) {
  msgEl._media = media;
  msgEl.querySelector('.msg-media')?.remove();
  releaseMedia(msgEl);
  const box = document.createElement('div');
  box.className = 'msg-media';
  msgEl.querySelector('.msg-bubble').after(box);
  let blob = bytes ? new Blob([bytes], { type: media.kind === 'image' ? 'image/png' : 'audio/wav' }) : null;
  if (!blob) blob = (await getMedia(media.id))?.blob || null;
  if (!blob) {
    box.className = 'msg-media gone';
    box.textContent = media.kind === 'image' ? 'This picture is no longer on this computer.' : 'This audio is no longer on this computer.';
    return;
  }
  const url = URL.createObjectURL(blob);
  msgEl._mediaUrl = url;
  if (media.kind === 'image') {
    const img = document.createElement('img');
    img.className = 'msg-picture';
    img.src = url;
    img.alt = media.prompt || 'Picture';
    if (media.width && media.height) { img.width = media.width; img.height = media.height; }
    // A button that opens it bigger over the chat, as a picture sent with a
    // question opens (file-view.js), with Save.
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'msg-picture-open';
    open.title = 'Open bigger';
    open.addEventListener('click', () => openFileView({
      name: media.prompt || 'Picture', kind: 'image', items: [{ kind: 'image', dataUrl: url }],
      meta: pictureCaption(media), save: { url, name: fileName(media, 'png') }
    }, open));
    open.appendChild(img);
    box.appendChild(open);
  } else {
    const audio = document.createElement('audio');
    audio.className = 'msg-audio';
    audio.controls = true;
    audio.preload = 'metadata';
    audio.src = url;
    box.appendChild(audio);
  }
  const bar = document.createElement('div');
  bar.className = 'msg-media-bar';
  const caption = document.createElement('span');
  caption.className = 'msg-media-caption';
  caption.textContent = media.kind === 'image'
    ? pictureCaption(media)
    : [media.model, Number.isFinite(media.seconds) ? seconds(media.seconds * 1000) : ''].filter(Boolean).join(' · ');
  bar.appendChild(caption);
  const save = document.createElement('a');
  save.className = 'msg-media-btn';
  save.href = url;
  save.download = fileName(media, media.kind === 'image' ? 'png' : 'wav');
  save.textContent = 'Save';
  bar.appendChild(save);
  if (media.kind === 'image') {
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'msg-media-btn';
    copy.textContent = 'Copy';
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
        copy.textContent = 'Copied';
      } catch {
        copy.textContent = 'Could not copy';
      }
      setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
    });
    bar.appendChild(copy);
  }
  box.appendChild(bar);
}

// Under an answer that was stopped: why, and Retry. 'repeat': it kept
// repeating itself. 'stop': the person stopped it, or the page was closed
// or refreshed while it came. 'failed': it broke off part way, as when the
// device running it left, and `said` is why. What was written stays as the
// message; with nothing written yet, only the note shows.
const STOPPED_NOTE = 'Stopped.';
function setStopped(msgEl, why = 'repeat', said = '') {
  msgEl._stopped = why === 'repeat' ? 'repeat' : 'stop';
  const bubble = msgEl.querySelector('.msg-bubble');
  if (!bubbleText(bubble).trim()) bubble.hidden = true;
  let note = msgEl.querySelector('.msg-stopped');
  if (!note) {
    note = document.createElement('div');
    note.className = 'msg-note msg-stopped';
    bubble.after(note);
  }
  note.textContent = (why === 'failed' && said ? fullStop(said) : why === 'repeat' ? REPEAT_NOTE : STOPPED_NOTE) + ' ';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'msg-inline-btn';
  retry.textContent = 'Retry';
  retry.addEventListener('click', () => msgEl._retry?.());
  note.appendChild(retry);
}

// The Thinking line while a picture is made: "Generating…", how far, and a bar.
function pictureStep(e) {
  if (e.phase === 'engine') return e.total ? `Getting the picture engine… ${Math.round(100 * e.received / e.total)}%` : 'Getting the picture engine…';
  if (e.phase === 'load') return 'Generating… loading the model';
  if (e.phase === 'steps' && e.steps) return `Generating… step ${Math.min(e.step, e.steps)} of ${e.steps}`;
  if (e.phase === 'decode') return 'Generating… finishing';
  return 'Generating…';
}

// How far a picture is, 0 to 1, from its progress, or null to leave it.
function pictureShare(e) {
  if (e.phase === 'engine' && e.total) return e.received / e.total;
  if (e.phase === 'load' && e.steps) return 0.1 * Math.min(e.step, e.steps) / e.steps;
  if (e.phase === 'steps' && e.steps) return 0.1 + 0.8 * Math.min(e.step, e.steps) / e.steps;
  if (e.phase === 'decode') return 0.92;
  if (e.phase === 'save') return 0.98;
  return null;
}

// A picture made on another of the person's devices (src/llm/mesh.js
// aiMeshImage), with its progress. Resolves with what came back, or null.
async function meshPicture(prompt, signal, show) {
  const bridge = window._llmBridge;
  const id = await bridge.meshImage({ prompt });
  const stop = () => { Promise.resolve(bridge.iteratorReturn(id)).catch(() => {}); };
  signal.addEventListener('abort', stop, { once: true });
  let device = '';
  try {
    for (;;) {
      const step = await untilStop(bridge.iteratorNext(id), signal);
      if (!step || step.done) return null;
      const v = step.value || {};
      if (v.done) return { ...v.done, device: v.done.device || device };
      if (v.route) { device = v.route.local ? '' : v.route.device; show({ phase: 'start' }, device); }
      if (v.progress) show(v.progress, device);
      if ('waiting' in v) show(v.waiting ? { waiting: v.waiting } : { phase: 'start' }, device);
    }
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

// A picture for an ask, on this computer or another of the person's
// devices, shown under the answer and kept with the chat on this computer.
// Resolves with the answer's text, or '' when stopped. Asked in voice mode
// (tap), voice mode says it is being made and shows how far it is.
async function makePicture(msgEl, thinking, prompt, signal, sessionId, where = 'here', tap = null) {
  const bridge = window._llmBridge;
  const job = 'pic-' + mediaId();
  const bar = document.createElement('div');
  bar.className = 'msg-progress';
  const fill = document.createElement('span');
  bar.appendChild(fill);
  thinking.textContent = 'Generating…';
  thinking.after(bar);
  tap?.making?.();
  tap?.step?.(thinking.textContent);
  const show = (e, device = '') => {
    thinking.textContent = e.waiting ? waitText(e.waiting) : pictureStep(e) + (device ? ' on ' + device : '');
    tap?.step?.(thinking.textContent);
    const share = pictureShare(e);
    if (share !== null) fill.style.width = Math.round(share * 100) + '%';
  };
  const unlisten = where === 'here' ? bridge.onImageProgress((e) => { if (e && e.job === job) show(e); }) : null;
  const onAbort = () => { if (where === 'here') Promise.resolve(bridge.stopImage(job)).catch(() => {}); };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    const made = where === 'mesh' ? await meshPicture(prompt, signal, show) : await bridge.makeImage({ job, prompt });
    if (signal.aborted || !made) return '';
    let name = made.model;
    if (where === 'here') {
      try { name = (await bridge.imageStatus()).models.find(m => m.id === made.model)?.name || name; } catch {}
    }
    const media = cleanMedia({ id: mediaId(), kind: 'image', model: [name, made.device].filter(Boolean).join(' on '), prompt, ms: made.ms, width: made.width, height: made.height });
    // Kept on this computer, never for an incognito chat.
    if (!isIncognito(sessionId)) await putMedia(media, made.png, 'image/png').catch(() => {});
    await showMedia(msgEl, media, made.png);
    return 'Picture: ' + prompt;
  } catch (err) {
    if (signal.aborted) return '';
    throw err;
  } finally {
    unlisten?.();
    signal.removeEventListener('abort', onAbort);
    bar.remove();
  }
}

// The picture this answer made, as voice mode shows it small: null for any other answer.
function madePicture(msgEl) {
  const media = msgEl._media;
  if (media?.kind !== 'image' || typeof msgEl._mediaUrl !== 'string' || !msgEl._mediaUrl) return null;
  return { src: msgEl._mediaUrl, width: media.width, height: media.height, alt: media.prompt || 'Picture' };
}

// "Show me the lighthouse picture again": a picture made in an earlier
// chat shows here again, from what this computer kept of it, and no model
// is asked (memory.js picturesToShow). Asked, a model could only say which
// chat it was in. This chat keeps a copy of its own: a chat deleted takes
// its pictures with it. '' when it is no such ask, or none of the pictures
// it may be is kept any more: the model answers from memory then.
const PICTURE_AGAIN = 'Here it is again: ';
async function showPictureAgain(msgEl, question, sessionId, signal) {
  if (!memoryEnabled || !window.llmMemory || isIncognito(sessionId)) return '';
  let entries = [];
  try { entries = await window.llmMemory.list({ appId: APP_ID, search: 'Picture: ', limit: PICTURE_LOOKBACK }); } catch { return ''; }
  for (const made of picturesToShow(entries, question) || []) {
    const kept = await madePictureOf(made);
    if (signal.aborted) return '';
    if (!kept) continue;
    const media = cleanMedia({ ...kept.record, id: mediaId() });
    const bytes = await kept.blob.arrayBuffer();
    if (!media || signal.aborted) return '';
    await putMedia(media, bytes, kept.type).catch(() => {});
    await showMedia(msgEl, media, bytes);
    return PICTURE_AGAIN + (media.prompt || made.words);
  }
  return '';
}

// A picture memory names, from the chat it was made in: its record and
// bytes (media.js getMedia), or null when that chat or picture is gone.
async function madePictureOf({ sessionId, words }) {
  // As its record keeps the words: the first 500 characters (media.js).
  const same = (a) => String(a || '').slice(0, 500).replace(/\s+/g, ' ').trim().toLowerCase();
  const want = same(words);
  let messages = [];
  try { messages = await store.chat(sessionId); } catch { return null; }
  const found = [...messages].reverse().find((m) => m?.media?.kind === 'image' && same(m.media.prompt) === want);
  if (!found) return null;
  const got = await getMedia(found.media.id).catch(() => null);
  return got?.kind === 'image' && got.blob ? { record: found.media, type: got.type, blob: got.blob } : null;
}

// An audio file of words read aloud with the voice from Settings.
async function makeAudio(msgEl, thinking, words, signal, sessionId) {
  const voice = voiceBridge();
  thinking.textContent = 'Making audio…';
  const text = words.slice(0, 5000);
  const made = await voice.render({ text, lang: speechLang(text) });
  if (signal.aborted) return '';
  // The voice it was read with: Settings' choice, else PeerSky's default.
  let model = '';
  try {
    const status = await voice.status();
    const id = status?.chosen?.voice || status?.defaultVoice || '';
    model = (await voice.voices()).find(v => v.id === id)?.name || '';
  } catch {}
  const media = cleanMedia({ id: mediaId(), kind: 'audio', prompt: text.slice(0, 120), seconds: made.seconds, model });
  if (!isIncognito(sessionId)) await putMedia(media, made.wav, 'audio/wav').catch(() => {});
  await showMedia(msgEl, media, made.wav);
  return 'Audio: ' + (text.length > 120 ? text.slice(0, 117) + '…' : text);
}

// The last answer's words, for "read this aloud".
function lastAnswerText(answerEl) {
  const answers = [...messagesEl.querySelectorAll('.message.msg-assistant')].filter(m => m !== answerEl && !m._media);
  const text = splitSources(bubbleText(answers.at(-1)?.querySelector('.msg-bubble'))).answer.trim();
  return text && !isNotice(text) && !OWN_REPLIES.has(text) && !cannotText(text) ? text : '';
}

// What an answer is for: every message sent since the last answer, as one.
// Two sent before an answer came are both answered.
function lastQuestion(answerEl, chat = null) {
  const els = (chat || [...messagesEl.querySelectorAll('.message')]).filter(m => m !== answerEl);
  const texts = els.map(m => bubbleText(m.querySelector('.msg-bubble')));
  return askedText(unanswered(els.map((m, i) => ({ role: m.dataset.role, text: texts[i] }))).map(i => texts[i]));
}

// What came before the question being asked: the last answer, the question
// it answered, and the answer before that ('' where there is none).
function lastTurns(chat) {
  const text = (i) => (i >= 0 ? bubbleText(chat[i].querySelector('.msg-bubble')).trim() : '');
  const back = (from, role) => {
    for (let i = from; i >= 0; i--) if (chat[i].dataset.role === role && (role !== 'assistant' || isAnswer(bubbleText(chat[i].querySelector('.msg-bubble'))))) return i;
    return -1;
  };
  const answer = back(chat.length - 1, 'assistant');
  const before = back(answer - 1, 'user');
  return { lastAnswer: text(answer), before: answer >= 0 ? text(before) : '', beforeAnswer: before >= 0 ? text(back(before - 1, 'assistant')) : '' };
}

// Whether the messages since the last answer carry files.
function hasFreshFiles() {
  const els = [...messagesEl.querySelectorAll('.message')];
  let last = -1;
  els.forEach((m, i) => { if (m.dataset.role === 'assistant' && isAnswer(bubbleText(m.querySelector('.msg-bubble')))) last = i; });
  return els.slice(last + 1).some(m => m.dataset.role === 'user' && (m._files?.length || m._attached?.length));
}

// Whether a follow-up sends pictures of earlier questions again (picturesAgain).
function sendsPicturesAgain(els) {
  let last = -1;
  els.forEach((m, i) => { if (m.dataset.role === 'assistant') last = i; });
  return els.slice(0, last).some(m => m.dataset.role === 'user' && m._attached?.some(a => a.kind === 'image'));
}

// Whether a message asks for a picture or audio, and whether a model here
// can make it: { make: 'image' | 'audio' | null, can }. PeerSky reads it
// with the AI mesh's askedToMake; an older PeerSky says nothing.
async function intentOf(text) {
  if (!text || typeof window._llmBridge?.intent !== 'function') return null;
  try { return await window._llmBridge.intent(text); } catch { return null; }
}

// intentOf, with the asks for a picture it leaves to the text model, read
// with the chat (picture-ask.js): "generate a cat in the snow", and after a
// picture "make it blue". Such an ask is a picture only when PeerSky can
// make one, here or on another device, which it says of the same ask put
// in words it reads (askedAs); else the model answers as it did. One it
// reads as a picture of the newest picture here ("turn it into a painting")
// is made of that one's words.
async function askOf(question, chat) {
  const ask = await intentOf(question);
  if (ask?.make && ask.make !== 'image') return ask;
  const answers = [...chat].reverse().filter(m => m.dataset.role === 'assistant');
  const pictureOf = (m) => m?._media?.kind === 'image' ? m._media.prompt || '' : '';
  if (ask?.make) {
    const last = pictureOf(answers.find(pictureOf));
    const prompt = last && pictureChange(question, last);
    return prompt ? { ...ask, prompt } : ask;
  }
  const prompt = pictureAsk(question, { last: pictureOf(answers[0]) });
  if (!prompt) return ask;
  const asked = await intentOf(askedAs(prompt));
  return asked?.make === 'image' && asked.can === true ? { ...asked, prompt } : ask;
}

// An ask for a picture or audio: made here when PeerSky can (a picture
// model, a voice), else AI Chat's own answer saying what to get. Resolves
// with the answer's text.
async function makeIt(ask, { msgEl, thinking, signal, sessionId, question, tap = null }) {
  if (ask.make === 'image') {
    if (ask.can !== true) return cannotText(ask.why) || NO_GENERATOR;
    return makePicture(msgEl, thinking, ask.prompt || question, signal, sessionId, ask.where === 'mesh' ? 'mesh' : 'here', tap);
  }
  if (ask.audio === 'music') return NO_MUSIC;
  if (ask.can !== true) return cannotText(ask.why) || NO_VOICE;
  const words = typeof ask.text === 'string' && ask.text.trim() ? ask.text : lastAnswerText(msgEl);
  if (!words) return NOTHING_TO_READ;
  return makeAudio(msgEl, thinking, words, signal, sessionId);
}

async function runInference() {
  if (!window._llmBridge?.chatStream) return;
  const sessionId  = currentSessionId;
  const controller = new AbortController();
  const me = { sessionId, controller, msgEl: null, phase: 'waiting', reason: null };
  run = me;
  // Messages that waited for this answer are its own now.
  for (const m of queued) markQueued(m, false);
  queued = [];
  updateSendButton();
  // A Retry or an edit took the later messages away: keep that.
  saveMessages();

  const builtin = modelMenu.builtin;
  const model   = modelMenu.value;
  // A chat with a folder: the model works in it with its tools, asking the
  // person before each change, and the web is not searched.
  const folder  = builtin ? folderFor(sessionId) : null;
  // This chat's messages, before the answer joins them: what its request
  // is built from, whichever chat is shown by then.
  const chat   = [...messagesEl.querySelectorAll('.message')];
  // A file to save and no folder for it: AI Chat says how (folder.js), and
  // no search or model goes before it. Asked, a model said it could not
  // reach the computer's files.
  const asker  = [...chat].reverse().find(m => m.dataset.role === 'user');
  const saving = !folder && !!window.aiFolder && savesFile(lastQuestion(null, chat));
  // A question with files is searched only when it asks for something on
  // the web about them, such as a paper's PDF: the model sees the files and
  // decides, and writes the search words from them (the AI mesh's
  // webSearch files). Nothing else about a file leaves this computer. So is
  // a follow-up that sends earlier pictures again: searched for its words,
  // the pages found buried the picture.
  const fresh   = hasFreshFiles() || sendsPicturesAgain(chat);
  // The person's own plan or choice with too little said ("plan a hike
  // trip"): the model asks one short question first (start.js asksFirst),
  // and nothing is searched for until they have answered.
  const turns = lastTurns(chat);
  // The reply to that one question: it is answered now, never asked about
  // again, and a place it names counts for the web and the map.
  const answering = !fresh && answersAsk(turns);
  const askFirst = !answering && asksFirst(lastQuestion(null, chat), { lastAnswer: turns.lastAnswer, files: fresh });
  // Said in voice mode: a short spoken answer, searched as a typed question
  // is, by the globe. Never searched with the globe on, "find a link to buy
  // a notebook" got "I can't find it" in voice mode alone.
  const spoken = [...chat].reverse().find(m => m.dataset.role === 'user')?._voice === true;
  // With the globe on, the question goes as a web search: PeerSky's model
  // decides whether the web would help, and searches only then.
  const search  = web && searchAvailable() && !fresh && !askFirst && !folder;
  // With it off, a question that clearly needs the web (news, weather,
  // prices...) turns it on: PeerSky decides strictly (the AI mesh's
  // webSearch strict).
  const auto    = !search && searchAvailable() && !fresh && !askFirst && !folder;
  // With files, the globe on or off: searched only if the model says so.
  const fileSearch = fresh && searchAvailable() && !askFirst && !folder;
  me.msgEl = addMessage('assistant', '', false);
  const msgEl  = me.msgEl;
  const bubble = msgEl.querySelector('.msg-bubble');
  const thinking = document.createElement('span');
  thinking.className = 'msg-thinking';
  // Which model answers and where, next to Thinking: "Thinking about
  // “...” · Qwen3.5 9B on Studio". The reasoning box says it too while it
  // fills. modelWord: the model alone, for "Loading Qwen3.5 9B".
  let label = '';
  let modelWord = '';
  let summary = null;
  // What it does now, in place of Thinking (status.js): a wait on a device
  // (route.js waitText), the web search's step (web.js), or its own step,
  // set below where each one happens. Voice mode, over the chat, says it too.
  let stepWords = '';
  let waitWords = '';
  let doing = null;
  const tap     = voiceTap;
  const thinkingWords = () => {
    const own = stepLine(doing);
    return waitWords || stepWords || (label && (!doing || doing.kind === 'think') ? own + ' · ' + label : own);
  };
  const showThinking = () => {
    thinking.textContent = thinkingWords();
    // Voice mode says the step alone, as the phone does, without the model.
    tap?.step?.(waitWords || stepWords || stepLine(doing));
  };
  const setDoing = (next) => {
    doing = next;
    showThinking();
  };
  // The reasoning box's line while it fills: what it thinks about.
  const reasonWords = () => thinkingLine(doing?.topic) + (label ? ' · ' + label : '');
  const nameOf = (r, raw) => routeModelName(r, raw, { picked: pickedName(), entries: modelMenu.entries });
  // No words for a while: a quiet note under Thinking, gone once words come.
  // Voice mode, over the chat, shows it too.
  let slowTimer = 0;
  const hideSlow = () => {
    clearTimeout(slowTimer);
    slowTimer = 0;
    if (msgEl.querySelector('.msg-slow')) tap?.slow?.('');
    msgEl.querySelector('.msg-slow')?.remove();
  };
  const armSlow = (ms) => {
    // Another server than the built-in engine may not be on the person's devices.
    if (!builtin) return;
    clearTimeout(slowTimer);
    slowTimer = setTimeout(() => {
      if (started || waitWords || !thinking.isConnected || msgEl.querySelector('.msg-slow')) return;
      const note = document.createElement('div');
      note.className = 'msg-slow';
      note.textContent = SLOW_NOTE;
      thinking.after(note);
      tap?.slow?.(SLOW_NOTE);
    }, ms);
  };
  // While it runs: the devices running it and the memory each holds for
  // it, "MacBook 3.1 GB · Studio 5.2 GB", under the answer.
  const showDevices = (text) => {
    let line = msgEl.querySelector('.msg-run');
    if (!text) { line?.remove(); return; }
    if (!line) {
      line = document.createElement('div');
      line.className = 'msg-run';
      msgEl.querySelector('.msg-bubble').after(line);
    }
    line.textContent = text;
  };
  const setLabel = (text) => {
    label = text || '';
    showThinking();
    if (summary && msgEl.querySelector('.msg-reasoning.live')) summary.textContent = reasonWords();
  };
  // What PeerSky said last, until it says for this question.
  modelWord = nameOf(cleanRoute(modelInfo?.route), modelInfo?.route);
  setLabel(runLabel(cleanRoute(modelInfo?.route), modelInfo?.route));
  bubble.appendChild(thinking);
  setInferBadge(sessionId, true);
  followDown();

  // The answer as it comes, with <think> when a server sends its reasoning
  // inside the answer, and the reasoning it sends apart.
  let assistantContent = '';
  let chunkReasoning   = '';
  let reasoning = null;
  let route     = null;
  let started   = false;
  let stream    = null;
  let frame     = 0;
  let failed    = false;
  // A picture or audio made here, or AI Chat's own answer to such an ask.
  let made      = false;
  // Stopped for writing the same thing over and over (repeat.js).
  let repeated  = false;
  // The questions it answers went to memory with it (keepQuestions).
  let keptQuestions = false;
  let checkedAt = 0;
  let savedAt   = Date.now();
  // How much of this answer voice mode listening to it has.
  let tapped    = 0;
  // The search's steps, and the sources the answer cites.
  let searching = null;
  let sources   = [];
  // The line under the answer says a device is not answering (waitText).
  let quiet     = false;
  // The answer went on on another device: what memory it holds there,
  // nothing says.
  let moved     = false;
  // Whether web search turned itself on for this answer.
  let turnedOn  = false;
  // A map for a question about a place, asked for once web search is on.
  let mapAsked  = false;
  const question = lastQuestion(msgEl, chat);
  // The files that go with the question: what the model reads first.
  let answered = -1;
  chat.forEach((m, i) => { if (m.dataset.role === 'assistant' && isAnswer(bubbleText(m.querySelector('.msg-bubble')))) answered = i; });
  const sent = chat.slice(answered + 1).filter(m => m.dataset.role === 'user').flatMap(m => m._files || []);
  const own = stepFor(question, sent);
  setDoing(own);
  const askMap = () => {
    if (mapAsked || typeof window._llmBridge?.webMap !== 'function') return;
    mapAsked = true;
    Promise.resolve(window._llmBridge.webMap(question, { reply: answering })).then(async (map) => {
      if (!map || (controller.signal.aborted && me.reason === 'restart') || !showMap(msgEl, map)) return;
      await keepMap(msgEl, map, sessionId);
      // The answer was saved before its map came: saved again with it.
      if (run !== me && sessionId === currentSessionId && msgEl.isConnected) saveMessages();
    }).catch(() => {});
  };
  const endLive = () => {
    const details = msgEl.querySelector('.msg-reasoning');
    if (!details?.classList.contains('live')) return;
    details.classList.remove('live');
    if (summary) summary.textContent = 'Thinking';
  };
  // Drawn at most once a frame: the markdown is drawn whole each time. The
  // list follows the answer down only while it is at the bottom, so it can
  // be scrolled up to read meanwhile.
  // live: drawn while the answer still comes (setBubble).
  const draw = (live = false) => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    const { thought, answer } = splitThink(assistantContent);
    const shown = [chunkReasoning, thought].filter(Boolean).join('\n');
    if (shown) {
      if (!reasoning) {
        reasoning = addReasoning(msgEl, reasonWords());
        summary = msgEl.querySelector('.msg-reasoning summary');
      }
      if (reasoning.data !== shown) reasoning.data = shown;
    }
    if (answer) {
      setBubble(bubble, withSources(answer, sources), true, live);
      endLive();
    }
    if (sessionId === currentSessionId) followDown();
    // Kept as it comes, so a page closed or refreshed meanwhile has what
    // was written (messageRecord marks it stopped).
    if (live && sessionId === currentSessionId && Date.now() - savedAt > 3000) {
      savedAt = Date.now();
      saveMessages();
    }
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => draw(true)); };
  // Stop ends the stream in PeerSky at once, not at the next token.
  const stop = () => stream?.close();
  controller.signal.addEventListener('abort', stop, { once: true });
  // A link's page is the question's subject, not a place to map.
  if (search && !saving && !hasLinks(question)) askMap();
  try {
    // Voice mode asked to open one of PeerSky's apps or pages: AI Chat
    // answers itself, with the steps and a link (places.js).
    const steps = spoken ? openAnswer(question) : '';
    if (steps) {
      assistantContent = steps;
      made = true;
      started = true;
    }
    if (saving && !made) {
      assistantContent = saveAnswer({ builtin, why: asker?._folder?.why, path: asker?._folder?.path });
      made = true;
      started = true;
    }
    // A picture made before, asked to see again: shown from where it is kept.
    if (!made && !folder) {
      const again = await untilStop(showPictureAgain(msgEl, question, sessionId, controller.signal), controller.signal);
      if (again) {
        assistantContent = again;
        made = true;
        started = true;
      }
    }
    // An ask for a picture or audio: a text model can't make either, so
    // AI Chat answers itself, with no model and no PeerSky docs.
    const ask = made ? null : await untilStop(askOf(question, chat), controller.signal);
    const kind = ask?.make === 'image' || ask?.make === 'audio' ? ask.make : null;
    if (kind && !controller.signal.aborted) {
      // Made here, or AI Chat's own answer: the model is not asked.
      assistantContent = await makeIt(ask, { msgEl, thinking, signal: controller.signal, sessionId, question, tap });
      made = true;
      started = true;
    }
    // From here no words for a while brings the slow note.
    if (!made) armSlow(slowAfter({ lastWordsAt: lastWords.at, sameModel: lastWords.model === model }));
    const info = made ? null : await infoFor();
    // The model and where it runs, at once: the one picked in the menu, or
    // with Automatic the one PeerSky plans for a question, until the
    // answer's route names the one it took.
    if (!made && !route) {
      setLabel(runLabel(cleanRoute(info?.route), info?.route));
      modelWord = nameOf(cleanRoute(info?.route), info?.route);
      showDevices(devicesText(cleanRoute(info?.route)));
    }
    // A how-to PeerSky's own help answers (ask.help) goes without memory of
    // earlier chats, unless it asks about them: an old answer to the same
    // question led a small model away from the help's steps. "How do I link
    // my phone on my computer?" names a device for the steps, not to point
    // back at what was said on it.
    const helpOnly = ask?.help === true && !asksRecent(question) && (!pointsBack(question) || HOW_TO.test(question));
    // Nor a question about the pages it links to: an old answer about
    // another page found its way into a summary.
    const linkOnly = !made && !folder && hasLinks(question) && typeof window._llmBridge?.readLinks === 'function';
    // A question about the past is answered from memory: that is its step
    // while memory is read, and until the words come when memory had it.
    // A question about the person ("what's my dog's name?") is answered from
    // what they said of themselves: its own words name nothing to say.
    const aboutMe = asksAboutMe(question);
    // "What do you know about me?" on a small model: AI Chat lists what the
    // person said of themselves, in their own words. Such a model took "my
    // dog" for its own and said it had none. A larger one answers it, from
    // the same lines (memory.js).
    if (!made && aboutMe && !sent.length && !hasLinks(question) && memoryEnabled && window.llmMemory && !isIncognito(sessionId) && answerModelIsSmall(answeringModel(info), modelMenu.entries)) {
      const mine = aboutMeAnswer(await untilStop(saidByMe(question), controller.signal));
      if (mine && !controller.signal.aborted) {
        assistantContent = mine;
        made = true;
        started = true;
      }
    }
    const remember = { kind: 'remember', topic: own.topic, about: aboutMe ? [] : memoryAbout(question) };
    if (!made && !helpOnly && !linkOnly && memoryEnabled && !isIncognito(sessionId) && (asksRecent(question) || pointsBack(question) || aboutMe)) setDoing(remember);
    // Nor a question with files, unless it points back at earlier chats:
    // two old story chats came with "what is the secret word in this
    // file?", and a small model wrote a story in place of reading the file.
    const fileOnly = fresh && !asksRecent(question) && !pointsBack(question) && !aboutMe;
    // Nor one PeerSky plans on a stranger's device ("Use public devices
    // when mine can't" is on, and none of the person's can answer): what
    // memory keeps never goes to the public mesh, so the question goes
    // without it, and the other devices are not asked.
    const stranger = cleanRoute(info?.route)?.public === true;
    // A reply to AI Chat's own question goes with the ask it answers.
    const memory  = made || helpOnly || linkOnly || fileOnly || stranger ? { text: '', devices: [] } : await buildMemoryContext(sessionId, info?.contextTokens, [answering ? turns.before : '', question].filter(Boolean).join('\n'), () => setDoing({ kind: 'devices', topic: own.topic }));
    const memCtx  = memory.text;
    setMemoryNote(msgEl, memory.devices);
    // A question about privacy or security is answered from PeerSky's own
    // facts, true for the way AI is set up here (privacy.js).
    const facts = !made && asksPrivacy(question) ? '\n\n' + privacyFacts({ builtin, publicMesh: publicMeshOn(info?.route) }) : '';
    // An ask whose answer may point to a service: private, open ones (start.js SERVICES).
    const services = !made && !facts && servicesAsked(question) ? '\n\n' + SERVICES : '';
    // A question about the person's last work, or one that points back
    // ("which rivers did I ask about on my Studio?"), is answered from
    // memory when memory has it: no web search, whose "could not check the
    // web" led a small model to say it could not know, and no PeerSky docs
    // on the app it names.
    const fromMemory = !!memCtx && (asksRecent(question) || pointsBack(question) || aboutMe);
    if (!made) setDoing(fromMemory ? remember : own);
    // Nor one about privacy, answered from PeerSky's facts: with the globe
    // on, pages about other apps' security led a small model to say there
    // was no browser called PeerSky.
    const webAsk = (search || auto || fileSearch) && !fromMemory && !facts;
    // Links in the question: the page at each one is read on this computer,
    // and the answer is from them, with the pages as its sources, in place
    // of a search for its words (read.js). With the globe off, a link needs
    // the web as news or weather does: it is read, and the globe goes on.
    let linked = null;
    if (linkOnly) {
      if (!(search || auto || fileSearch)) {
        assistantContent = NEEDS_WEB;
        made = true;
        started = true;
      } else {
        stepWords = readingText(linksOf(question));
        showThinking();
        const read = await untilStop(readQuestionLinks(question, { readLinks: window._llmBridge.readLinks, readPdf: pdfText }), controller.signal);
        stepWords = '';
        showThinking();
        if (!read.pages.length) {
          // Nothing to go on: AI Chat says why, and no model guesses.
          assistantContent = unreadAnswer(read.unread);
          made = true;
          started = true;
        } else {
          linked = read;
          if (auto && !web) {
            turnedOn = true;
            setWeb(true);
          }
          setWebNote(msgEl, read.unread.length ? linksNote(read.unread) : turnedOn ? 'auto' : null);
          showSources(bubble, read.pages.map((p, i) => ({ n: i + 1, title: p.title || linkLabel(p.url), url: p.url })));
        }
      }
    }
    // An ask for a site: how to write one, which AI Chat then shows (site.js).
    // In a folder the model writes the site's files there itself.
    const site = !made && !spoken && !folder && asksForSite(question) ? '\n\n' + SITE_RULES : '';
    const systemWith = (memory) => SYSTEM_PROMPT + services + (spoken ? '\n\n' + VOICE_ANSWERS : '') + site + memory + facts + (askFirst ? '\n\n' + ASK_FIRST : answering ? '\n\n' + ANSWER_NOW : '');
    // A long file asked about as a whole is read in parts first, the model
    // writing notes on each, and the answer comes from them (whole.js): the
    // question's files, or the chat's newest when it has none of its own.
    if (!made && !linked && !folder && asksWhole(question)) {
      const files = sent.length ? sent : [...chat].reverse().find(m => m.dataset.role === 'user' && m._files?.length)?._files || [];
      const long = tooLong(files, budgetFor({ contextTokens: info?.contextTokens, usedTokens: textTokens(systemWith('') + question) + 16 }));
      if (long.length) {
        await readInParts(long, {
          question,
          contextTokens: info?.contextTokens,
          open: (args) => openChatStream(builtin ? { ...args, model } : args),
          onStep: (line) => { stepWords = line; showThinking(); hideSlow(); armSlow(SLOW_AFTER); },
          signal: controller.signal
        });
        stepWords = '';
        showThinking();
      }
    }
    // Without the memory, for a question whose files need its room.
    const request = made ? null : await buildRequest(systemWith(memCtx), info, msgEl, linked ? true : webAsk && fileSearch ? 'files' : webAsk, chat, { lean: memCtx ? systemWith('') : null, answerTokens: site ? SITE_MAX_TOKENS : 0 });
    // A model that reads no pictures gets none: it reads the rest.
    if (request?.noVision?.size && !fromMemory) setDoing(stepFor(question, sent.filter(f => f.kind !== 'image')));
    if (request?.empty) throw new Error(NOTHING_FIT);
    if (request && !controller.signal.aborted) {
      const args = { messages: request.messages };
      // Another server than the built-in engine answers with its own model.
      if (builtin) args.model = model;
      if (auto && webAsk) args.strict = true;
      // The model sees the files and searches only for what they show.
      if (fileSearch && webAsk) {
        args.strict = true;
        args.files = true;
      }
      if (spoken) args.maxTokens = VOICE_MAX_TOKENS;
      if (site) args.maxTokens = SITE_MAX_TOKENS;
      if (fromMemory) args.docs = false;
      // Files, pictures and what memory keeps stay on the person's own
      // devices: PeerSky never sends such a question to the public mesh.
      if (keepsOwn({ files: request.files, memory: !!memCtx && !request.lean })) args.private = true;
      // So does a chat that worked in a folder, or that did once: its
      // answers tell of what they were given.
      if (usedFolder(chat) || keptOwn(chat)) args.private = true;
      if (args.private) msgEl._own = true;
      // The question this one replies to: with the globe off, a reply
      // naming a place is searched as "plan a day hike near Pune" would be.
      if (answering && webAsk) args.about = turns.before.slice(0, 400);
      // The pages read for its links: PeerSky answers from them, no search.
      if (linked) {
        args.pages = linked.pages;
        args.unread = linked.unread;
      }
      const opening = folder ? openFolderStream({ chat: sessionId, messages: args.messages, model }) : openChatStream(args, webAsk || !!linked);
      // Stopped before PeerSky handed the stream over: close it when it does.
      opening.then(s => { if (controller.signal.aborted) s.close(); }, () => {});
      stream = await untilStop(opening, controller.signal);
    }
    while (stream && !controller.signal.aborted) {
      const step = await untilStop(stream.next(), controller.signal);
      if (!step || step.done) break;
      const chunk = typeof step.value === 'string' ? { content: step.value } : (step.value || {});
      // In a folder: the steps it takes, and the card that asks before a
      // change (folder-ui.js). What it wrote before a step is not its answer.
      if (folder && chunk.folder && typeof chunk.folder === 'object') {
        const event = chunk.folder;
        if (event.turn || event.step || event.retry) {
          assistantContent = '';
          checkedAt = 0;
          if (started) {
            started = false;
            setBubble(bubble, '');
            bubble.appendChild(thinking);
          }
        }
        if (event.step) me.phase = 'writing';
        if (event.done) assistantContent = String(event.done.content || '');
        stepWords = folderEvent(msgEl, event, stream.run);
        showThinking();
        hideSlow();
        if (!event.ask) armSlow(SLOW_AFTER);
        if (sessionId === currentSessionId) followDown();
        continue;
      }
      // A web search's steps come first, then its sources, then the answer.
      // Until the answer itself comes, a message sent now starts it over.
      if (chunk.search && typeof chunk.search === 'object') {
        // A question sent with the globe off that PeerSky found needs the
        // web: the globe goes on, for this and the next questions, and the
        // answer says so.
        if (auto && chunk.search.step === 'searching' && !turnedOn) {
          turnedOn = true;
          if (!web) setWeb(true);
          setWebNote(msgEl, 'auto');
          askMap();
        }
        searching = searchStep(searching, chunk.search);
        // Deciding whether to search shows nothing when the person did not
        // ask for the web (the globe off, or files): only a search that
        // begins, as on the phone.
        stepWords = (auto || fileSearch) && searching.phase === 'queries' ? '' : stepText(searching);
        showThinking();
        // A search step is news: the wait counts from here.
        hideSlow();
        armSlow(SLOW_AFTER);
        // The pages show while they are read, before the answer starts.
        if (chunk.search.step === 'reading' && Array.isArray(chunk.search.sources)) showSources(bubble, chunk.search.sources);
        if (searching.done) {
          sources = searching.done.sources;
          // Searched for a question with files: the words searched, which
          // came from them, are named. The files themselves did not go.
          // The links' own note stays, set when they were read.
          if (!linked) setWebNote(msgEl, fileSearch && searching.done.searched ? filesNote(searching.queries) : noteReason(searching.done) || (turnedOn ? 'auto' : null));
          showSources(bubble, sources);
        }
        continue;
      }
      // It waits for another answer to finish, or for a busy device:
      // { reason, ahead }, then false once it no longer waits.
      if ('waiting' in chunk) {
        waitWords = chunk.waiting ? waitText(chunk.waiting, { model: modelWord }) : '';
        showThinking();
        // Short of memory, busy or loading: the memory the plan counts on
        // those devices is not in use yet, so the line under the answer
        // does not say it is. The route puts it back when the answer starts.
        if (waitsOnDevices(chunk.waiting)) showDevices('');
        // The device writing the answer has gone quiet, and the AI mesh is
        // still trying: said in the line under the answer, in place of the
        // memory in use, since the words above it stay. Back to the devices
        // once words come again. A minute of nothing told a person less.
        if (chunk.waiting?.reason === 'silent') {
          quiet = true;
          showDevices(waitWords);
        } else if (quiet) {
          quiet = false;
          showDevices(moved ? '' : devicesText(route));
        }
        // The waiting line says why it takes long; once it is over, the
        // wait counts again.
        hideSlow();
        if (!chunk.waiting) armSlow(SLOW_AFTER);
      }
      // Before the answer starts: the model and devices planned for this
      // very chat, which with Automatic may not be the ones a short
      // question would get. The Thinking line names them from here.
      if (chunk.planned && typeof chunk.planned === 'object') {
        if (!route) {
          const planned = cleanRoute(chunk.planned);
          modelWord = nameOf(planned, chunk.planned);
          setLabel(runLabel(planned, chunk.planned));
          showDevices(devicesText(planned));
        }
        continue;
      }
      // The first delta says where the answer runs (newer PeerSky only).
      if (chunk.route && !route) {
        route = cleanRoute(chunk.route);
        // One name for the model in the Thinking line, the answer's label
        // and the model menu.
        const named = routeModelName(route, chunk.route, { picked: pickedName(), entries: modelMenu.entries });
        if (named) route.model = named;
        setMessageRoute(msgEl, route);
        if (named) modelWord = named;
        modelInfo = { ...(modelInfo || {}), route: chunk.route };
        waitWords = '';
        setLabel(runLabel(route, chunk.route));
        showDevices(devicesText(route));
        if (!started && !msgEl.querySelector('.msg-slow')) armSlow(SLOW_AFTER);
      }
      // Another device split the answer: how, once it is over.
      if (chunk.served && typeof chunk.served === 'object' && route) {
        route = withServed(route, chunk.served);
        setMessageRoute(msgEl, route);
        continue;
      }
      // The device running the answer stopped, and another one carries it
      // on from where it was. Nothing of the answer is lost or said twice.
      // The memory in use under the answer was the devices' it left, so
      // that line goes, and stays gone.
      if (chunk.recovered && typeof chunk.recovered === 'object' && route) {
        const name = String(chunk.recovered.toName || '').slice(0, 64);
        route = { ...route, continued: [...(route.continued || []), name].slice(-4) };
        setMessageRoute(msgEl, route);
        moved = true;
        showDevices('');
      }
      const thought = reasoningOf(chunk);
      const text    = typeof chunk.content === 'string' ? chunk.content : '';
      if (!thought && !text) continue;
      // The Thinking placeholder stays until the model says something, its
      // reasoning included.
      if (!started) {
        started = true;
        thinking.remove();
        hideSlow();
        lastWords = { at: Date.now(), model };
      }
      chunkReasoning += thought;
      assistantContent += text;
      const parts = splitThink(assistantContent);
      // Whether the model has begun the answer itself, for messages sent now.
      if (me.phase !== 'writing') {
        me.phase = phaseAfter(me.phase, { reasoning: chunkReasoning || parts.thought, answer: parts.answer });
      }
      // Voice mode speaks the answer as it comes. What it was given turned
      // out to be thinking (a server that sends it inside the answer, its
      // closing tag only now): no more of that is said, and the answer
      // itself starts.
      if (tap && parts.answer.length < tapped) { tap.restart?.(); tapped = 0; }
      if (tap && parts.answer.length > tapped) { tap.delta(parts.answer.slice(tapped)); tapped = parts.answer.length; }
      // A model that writes the same thing over and over is stopped, its
      // first copy kept (repeat.js).
      const looked = parts.answer.length + chunkReasoning.length;
      if (looked - checkedAt >= 24) {
        checkedAt = looked;
        const inAnswer = repeatCut(parts.answer);
        const inThought = inAnswer ? null : repeatCut(chunkReasoning || parts.thought);
        if (inAnswer || inThought) {
          repeated = true;
          if (inAnswer) assistantContent = (parts.thought ? '<think>' + parts.thought + '</think>' : '') + parts.answer.slice(0, inAnswer.at);
          else if (chunkReasoning) chunkReasoning = chunkReasoning.slice(0, inThought.at);
          else assistantContent = '<think>' + parts.thought.slice(0, inThought.at) + '</think>';
          break;
        }
      }
      schedule();
    }
    stop();
    thinking.remove();
    draw();
    const answer = splitThink(assistantContent).answer;
    tap?.end({ answer, aborted: controller.signal.aborted, sources, picture: madePicture(msgEl) });
    // A spoken answer is kept once voice mode begins to say it: words said
    // before that join the question and start it over (addToQuestion).
    if (tap?.heard && answer.trim() && !controller.signal.aborted) {
      await Promise.race([untilStop(tap.heard, controller.signal), new Promise(resolve => setTimeout(resolve, VOICE_HOLD_MAX))]).catch(() => {});
    }
    if (repeated) setStopped(msgEl);
    // Stopped before any words: a quiet note with Retry, no message.
    if (!answer.trim() && controller.signal.aborted) {
      setBubble(bubble, '');
      setStopped(msgEl, 'stop');
    } else if (controller.signal.aborted && me.reason !== 'restart' && !repeated) {
      // Stopped part way: what was written stays, and says it was stopped.
      setStopped(msgEl, 'stop');
    } else if (!answer.trim()) {
      // A thinking model can run out of tokens before it answers: say so
      // rather than leave an empty bubble.
      setBubble(bubble, '✕ No answer');
    }
    // A site in it shows under it, once it is all there.
    if (answer.trim() && me.reason !== 'restart' && !controller.signal.aborted && !repeated) showSiteOf(msgEl, answer);
    // With Automatic, the model that answered, which the route names. The
    // sources go with it, as a list after the answer.
    if (answer.trim() && me.reason !== 'restart') {
      // The questions it answers go to memory with it, at its time: never
      // before, so one that got no answer, as with no model yet, is not kept.
      const ts = new Date().toISOString();
      keptQuestions = await keepQuestions(chat, sessionId, ts);
      await saveToMemory('assistant', withSources(answer, sources), sessionId, { model: msgEl._media?.model || route?.model || modelName(), route, web: msgEl._webNote, ts });
      msgEl._ts = ts;
    }
  } catch (err) {
    stop();
    thinking.remove();
    draw();
    const answer = splitThink(assistantContent).answer;
    tap?.end({ answer, aborted: controller.signal.aborted, failed: !controller.signal.aborted });
    // Stopped by the person, or by PeerSky because the page was closed or
    // refreshed ("Stopped" comes back for the read that was waiting): what
    // was written stays, with a quiet note and Retry. Never a warning.
    if (controller.signal.aborted || errorText(err) === 'Stopped') {
      setBubble(bubble, answer.trim() ? withSources(answer, sources) : '', true);
      if (me.reason !== 'restart') setStopped(msgEl, 'stop');
    } else if (answer.trim()) {
      // It broke off part way, as when the device running it left or went
      // quiet: what was written stays, with why and Retry under it. It is
      // kept as a stopped answer is, so the chat stays in the list.
      failed = true;
      const why = errorText(err);
      setBubble(bubble, withSources(answer, sources), true);
      setStopped(msgEl, 'failed', why);
      if (needsSettings(why)) addSettingsLink(msgEl);
      const ts = new Date().toISOString();
      keptQuestions = await keepQuestions(chat, sessionId, ts).catch(() => false);
      await saveToMemory('assistant', withSources(answer, sources), sessionId, { model: route?.model || modelName(), route, web: msgEl._webNote, ts });
      msgEl._ts = ts;
    } else { failed = true; showError(msgEl, errorText(err)); }
  } finally {
    controller.signal.removeEventListener('abort', stop);
    hideSlow();
    showDevices('');
    endLive();
    if (folder) endFolder(msgEl);
    if (run === me) run = null;
    setInferBadge(sessionId, false);
    if (me.reason === 'restart') {
      // It starts over with the messages sent before it wrote anything:
      // now, or when the person comes back to a chat left meanwhile.
      msgEl.remove();
      if (sessionId === currentSessionId) runInference();
      else if (shelf.peek(sessionId)?.els) {
        const els = shelf.peek(sessionId).els.filter(m => m !== msgEl);
        let last = -1;
        els.forEach((m, i) => { if (m.dataset.role === 'assistant') last = i; });
        shelf.keep(sessionId, { els, queued: els.slice(last + 1).filter(m => m.dataset.role === 'user') });
      }
    } else {
      if (sessionId === currentSessionId) saveMessages();
      else saveAnswerTo(sessionId, msgEl, keptQuestions);
      // The messages sent while it was written get the next answer,
      // together: now, or in a chat left meanwhile when the person comes
      // back to it (enterChat).
      if (queued.length && !failed && me.reason !== 'stop' && sessionId === currentSessionId) {
        runInference();
      } else if (queued.length && !failed && me.reason !== 'stop' && !isIncognito(sessionId) && shelf.peek(sessionId)) {
        shelf.keep(sessionId, { queued });
        queued = [];
      } else {
        for (const m of queued) markQueued(m, false);
        queued = [];
      }
      // A chat finished in the background is drawn from its saved copy next
      // time, unless messages still wait in it.
      if (sessionId !== currentSessionId && !shelf.peek(sessionId)?.queued.length) shelf.keep(sessionId, { els: null });
      loadSidebar();
    }
    updateSendButton();
  }
}

// A question that asks how to do something.
const HOW_TO = /^\s*(?:how (?:do|can|could|should|would|will) (?:i|we|you)|how to|where (?:do|can) (?:i|we))\b/i;

// The text of a PDF a link points to, read with the reader attached PDFs
// get (files.js), its text only.
async function pdfText(bytes, name) {
  const title = String(name || 'page').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 120);
  const file = new File([bytes], /\.pdf$/i.test(title) ? title : title + '.pdf', { type: 'application/pdf' });
  const { items } = await readFile(file, { vision: false });
  return items.filter(i => i.kind === 'text').map(i => i.text).join('\n');
}

// A chat stream read through the bridge, so Stop can end it right away. The
// iterator window.llm.chat returns runs its return() only after the next
// token, so a Stop while a model loads or reads a long prompt kept it busy.
// Every PeerSky with window.llm has these bridge calls: window.llm uses them.
async function openChatStream(args, search = false) {
  const bridge = window._llmBridge;
  const id = await (search ? bridge.searchStream(args) : bridge.chatStream(args));
  let closed = false;
  return {
    next: () => bridge.iteratorNext(id),
    close() {
      if (closed) return;
      closed = true;
      // Sent at once, so it still goes out while the page unloads.
      try { Promise.resolve(bridge.iteratorReturn(id)).catch(() => {}); } catch {}
    }
  };
}

// What the promise gives, or null as soon as Stop is pressed. A value still on
// its way is dropped.
function untilStop(promise, signal) {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve(null);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

// What a thinking model says before its answer. llama.cpp sends it as
// reasoning_content, some servers as reasoning.
function reasoningOf(chunk) {
  if (typeof chunk.reasoning_content === 'string') return chunk.reasoning_content;
  if (typeof chunk.reasoning === 'string') return chunk.reasoning;
  return '';
}

// The reasoning, folded away above the answer. It is shown only: Copy, the
// saved chat and the next request all take the answer alone. While it fills,
// its summary says what it thinks about and which model is thinking.
function addReasoning(msgEl, label = 'Thinking') {
  const details = document.createElement('details');
  details.className = 'msg-reasoning live';
  const summary = document.createElement('summary');
  summary.textContent = label;
  const body = document.createElement('div');
  body.className = 'msg-reasoning-text';
  const text = document.createTextNode('');
  body.appendChild(text);
  details.append(summary, body);
  msgEl.querySelector('.msg-bubble').before(details);
  return text;
}

// The message PeerSky wrote, without what Electron puts around an error from
// the main process ("Error invoking remote method 'llm-iterate-next': Error: ").

// A sentence ends with a full stop, whoever wrote it: "The other device
// stopped answering" comes without one.
function fullStop(text) {
  const value = String(text || '').trim();
  return !value || /[.!?…]$/.test(value) ? value : value + '.';
}

// Errors that the AI settings fix: no model chosen yet, AI turned off, or
// the device running the model left and none here has it. When this
// computer has it, the words say to try again, and Settings fixes nothing.
function needsSettings(text) {
  return /^(No model yet|LLM API is disabled|The device running this model left\. Get a model)/.test(text);
}

function showError(msgEl, text) {
  setBubble(msgEl.querySelector('.msg-bubble'), '\u26A0\uFE0F ' + text);
  if (needsSettings(text)) addSettingsLink(msgEl);
}

function addSettingsLink(msgEl) {
  if (msgEl.querySelector('.msg-settings-link')) return;
  const a = document.createElement('a');
  a.className = 'msg-settings-link';
  a.href = 'peersky://settings/llm';
  a.textContent = 'Open ' + SETTINGS_WORDS;
  msgEl.querySelector('.msg-bubble').after(a);
}

function setInferBadge(sessionId, on) {
  const item = historyList.querySelector(`.history-item[data-session-id="${sessionId}"]`);
  if (item) item.classList.toggle('generating', on);
}

function modelName() {
  return String(modelInfo?.model || '').slice(0, 128);
}

// ts: a question and its answer share theirs, so memory sees one exchange.
async function saveToMemory(role, content, sessionId = currentSessionId, { model = modelName(), route = null, files = null, web = null, ts = null } = {}) {
  // An incognito chat writes nothing to memory.
  if (!memoryEnabled || !window.llmMemory || isIncognito(sessionId)) return;
  const entry = { appId: APP_ID, sessionId, role, content, model, ts: ts || new Date().toISOString() };
  const meta = {};
  if (route) meta.route = route;
  // A question keeps the names of its files, not what is in them.
  if (files?.length) meta.files = files.slice(0, 50).map(name => String(name).slice(0, 200));
  // Why the web search behind an answer found nothing to read.
  if (web) meta.web = web;
  if (Object.keys(meta).length) entry.meta = meta;
  try {
    await window.llmMemory.add(entry);
  } catch {}
}

// A message's part in the chat: a notice, or an answer stopped before any
// words, answers nothing.
function roleOf(m) {
  return m.dataset.role === 'assistant' && !isAnswer(bubbleText(m.querySelector('.msg-bubble'))) ? 'notice' : m.dataset.role;
}

// The questions an answer answers, kept in memory just before it and at its
// time (memory.js questionsToKeep): those sent since the last answer that
// memory does not have yet. True when it kept any.
async function keepQuestions(chat, sessionId, ts) {
  const picked = questionsToKeep(chat.map(m => ({ role: roleOf(m), kept: !m._unkept })));
  for (const i of picked) {
    const m = chat[i];
    m._unkept = false;
    m._ts = ts;
    await saveToMemory('user', bubbleText(m.querySelector('.msg-bubble')), sessionId, { files: (m._attached || []).map(f => f.name), ts });
  }
  return picked.length > 0;
}

function relTime(ts) {
  if (!ts) return '';
  const m = Math.floor((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 1)  return 'just now';
  if (m < 60) return m + 'm ago';
  const h = Math.floor(m / 60);
  if (h < 24) return h + 'h ago';
  return Math.floor(h / 24) + 'd ago';
}
