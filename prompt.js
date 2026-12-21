// What AI Chat tells a model about answering, and the chat as the model gets
// it. The phone's AI Chat answers by the same rules (app/ai/ai-chat.mjs).

// No persona: one made small models bring PeerSky into answers. Answers are
// full sentences, which keep what was asked for the next question.
export const ANSWER_RULES = Object.freeze([
  'People type fast: read typos, missing words and slang as what they meant, and answer that without correcting or commenting on how they wrote it.',
  'Answer every message they sent since your last answer.',
  'Start with the answer itself, in a full sentence, with no preamble.',
  'Be direct and confident where the facts support it. Never open with a hedge such as "I\'m not sure", "It seems" or "I think".',
  'When something is really uncertain, say exactly what, in a few words, after the answer.',
  'Ask a short question instead of answering only when the message could mean two things that need different answers. Otherwise never end with a question or an offer.',
  'Fit the length to the question: brief for a simple one, steps or detail when it needs them.',
  'Never make up facts, links or numbers.'
]);

export const SYSTEM_PROMPT =
  "You are PeerSky's AI assistant, in PeerSky, a local-first, peer-to-peer browser made by P2P Labs. " +
  'Never help with harmful, illegal or privacy-violating activities.\n\n' +
  ANSWER_RULES.map(rule => '- ' + rule).join('\n');

// Errors, Cancelled and No answer are PeerSky's own words, never an answer.
export function isNotice(text) {
  return /^(⚠️? |✕ )/.test(String(text ?? ''));
}

/** Whether an answer's words are an answer: not a notice, and not empty. */
export function isAnswer(text) {
  const words = String(text ?? '').trim();
  return !!words && !isNotice(words);
}

// Indexes of the person's messages since the last answer, oldest first. A
// notice, or an answer stopped before any words, answers nothing.
export function unanswered(messages) {
  const list = Array.isArray(messages) ? messages : [];
  let last = -1;
  list.forEach((m, i) => { if (m?.role === 'assistant' && isAnswer(m.text)) last = i; });
  const out = [];
  for (let i = last + 1; i < list.length; i++) if (list[i]?.role === 'user') out.push(i);
  return out;
}

/** What those messages ask, together: their words, one after another. */
export function askedText(texts) {
  return (Array.isArray(texts) ? texts : []).map(t => String(t ?? '').trim()).filter(Boolean).join('\n\n');
}

function parts(content) {
  if (Array.isArray(content)) return content;
  const text = typeof content === 'string' ? content : '';
  return text ? [{ type: 'text', text }] : [];
}

// Two turns as one: their text a blank line apart, pictures where they were.
function joined(a, b) {
  if (typeof a === 'string' && typeof b === 'string') return [a, b].filter(t => t.trim()).join('\n\n');
  const out = [];
  for (const part of [...parts(a), ...parts(b)]) {
    const before = out.at(-1);
    if (part?.type === 'text' && before?.type === 'text') {
      out[out.length - 1] = { ...before, text: [before.text, part.text].filter(t => t.trim()).join('\n\n') };
    } else {
      out.push(part);
    }
  }
  return out;
}

// Turns of one role in a row go as one: a model answered only the second of
// two, and some chat templates refuse turns that don't alternate.
export function joinTurns(messages) {
  const out = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    const before = out.at(-1);
    if (before && m?.role !== 'system' && before.role === m?.role) {
      out[out.length - 1] = { ...before, content: joined(before.content, m.content) };
    } else {
      out.push(m);
    }
  }
  return out;
}
