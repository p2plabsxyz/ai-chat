// The microphone by a message box: speak a message, then edit and send it.
// In AI Chat's own chats (llm-chat.js) and an agent's (agents-ui.js).
//
// Click to listen, click again (or stop talking) to have it written into
// the message box. It asks for the microphone once, through PeerSky's
// usual prompt. Voice detection and speech to text run in PeerSky, on this
// computer (src/llm/voice).

import { Mic, RATE } from './voice.js';
import { cannotText, errorText, voiceBridge } from './msg-actions.js';

// Voice detection gets the microphone this often.
const FEED = Math.round(RATE * 0.25);
// Quiet this long after talking stops it; nothing said for this long too.
const QUIET = 1200;
const NOTHING = 8000;

/** Words said, after what is in the box already. */
export function joinWords(before, words) {
  return before && !/\s$/.test(before) ? before + ' ' + words : before + words;
}

/**
 * @param {object} hooks
 * @param {HTMLButtonElement} hooks.button The microphone button.
 * @param {(text: string, options?: object) => void} hooks.say A short line to the person.
 * @param {() => string} hooks.where The chat the words are for, as listening starts.
 * @param {(words: string, chat: string) => void} hooks.put Writes the words in that chat's box.
 */
export function createDictation({ button, say, where, put }) {
  let dictation = null;

  function setState(listening, writing = false) {
    button.setAttribute('aria-pressed', String(listening));
    button.classList.toggle('writing', writing);
    button.title = writing ? 'Writing down what you said…' : listening ? 'Stop and write it down' : 'Speak your message';
    button.setAttribute('aria-label', button.title);
    if (!listening) button.style.setProperty('--level', '0');
  }

  async function start() {
    const voice = voiceBridge();
    if (!voice || dictation) return;
    let status = null;
    try { status = await voice.status(); } catch {}
    // This computer cannot do voice at all: PeerSky's own words for why.
    if (!status?.available) { say(cannotText(status?.message) || 'Voice is not available in this PeerSky.', { long: true }); return; }
    if (!status.packs.some(p => p.kind === 'stt' && p.installed)) {
      say('No speech to text model yet. Get one in Settings > AI / LLMs, under Voice.', { long: true });
      return;
    }
    const vad = status.packs.some(p => p.id === 'silero-vad' && p.installed);
    // Speech to text loads its model while the person talks (voice-mode.js).
    Promise.resolve(voice.transcribe({ pcm: new Int16Array(RATE / 2).buffer, language: 'en' })).catch(() => {});
    const d = { chunks: [], samples: 0, batch: [], batchLength: 0, session: null, heard: false, quietSince: 0, started: Date.now(), feeding: Promise.resolve(), done: false, chat: where() };
    dictation = d;
    setState(true);
    const check = (speaking) => {
      const now = Date.now();
      if (speaking) { d.heard = true; d.quietSince = 0; return; }
      if (d.heard) {
        if (!d.quietSince) d.quietSince = now;
        if (now - d.quietSince > QUIET) finish();
      } else if (now - d.started > NOTHING) finish();
    };
    d.mic = new Mic({
      onLevel: (level) => {
        button.style.setProperty('--level', level.toFixed(2));
        // Without voice detection, loudness says when someone talks.
        if (!vad && !d.done) check(level > 0.45);
      },
      onChunk: (pcm) => {
        if (d.done) return;
        d.chunks.push(pcm);
        d.samples += pcm.length;
        if (d.samples > 110 * RATE) { finish(); return; }
        if (!d.session) return;
        d.batch.push(pcm);
        d.batchLength += pcm.length;
        if (d.batchLength < FEED) return;
        const all = new Int16Array(d.batchLength);
        let at = 0;
        for (const b of d.batch) { all.set(b, at); at += b.length; }
        d.batch = [];
        d.batchLength = 0;
        const id = d.session;
        d.feeding = d.feeding.then(async () => {
          if (d.done) return;
          try { check(!!(await voice.listenFeed(id, all.buffer)).speaking); } catch {}
        });
      }
    });
    try {
      await d.mic.start();
    } catch (err) {
      dictation = null;
      setState(false);
      say(err?.name === 'NotAllowedError' ? 'AI Chat may not use the microphone. Allow it in the site panel by the address bar.' : 'Could not use the microphone: ' + errorText(err), { long: true });
      return;
    }
    if (vad) {
      try { d.session = (await voice.listenStart({ minSilence: 0.8 })).id; } catch {}
    }
  }

  async function finish() {
    const d = dictation;
    if (!d || d.done) return;
    d.done = true;
    d.mic?.stop();
    const voice = voiceBridge();
    if (d.session) Promise.resolve(voice.listenStop(d.session)).catch(() => {});
    if (!d.heard || d.samples < RATE * 0.3) {
      dictation = null;
      setState(false);
      say('Did not hear anything.');
      return;
    }
    const all = new Int16Array(d.samples);
    let at = 0;
    for (const c of d.chunks) { all.set(c, at); at += c.length; }
    setState(false, true);
    try {
      const result = await voice.transcribe({ pcm: all.buffer, language: 'auto' });
      const words = String(result?.text || '').trim();
      if (words) put(words, d.chat);
      else say('Did not catch any words.');
    } catch (err) {
      say(errorText(err), { long: true });
    } finally {
      dictation = null;
      setState(false);
    }
  }

  button.hidden = !voiceBridge();
  button.addEventListener('click', () => { if (dictation) finish(); else start(); });

  return {
    get on() { return dictation !== null; },
    finish,
    // AI turned off: the microphone stops now, and nothing is written.
    stop() {
      if (!dictation) return;
      dictation.done = true;
      dictation.mic?.stop();
      dictation = null;
      setState(false);
    }
  };
}
