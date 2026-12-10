// The card that asks before a change, for an agent's run (agents-ui.js) and
// for a chat's folder (folder-ui.js): the question, the whole change, and
// Allow and Don't allow. Those two buttons are its only ways out, and
// nothing but a click or a key press on them answers. Everything in it is
// text: a file or a page never becomes markup here.

import { WORDS, askWords } from './agents.js';

function el(tag, className, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * @param {object} ask { id, preview, again }.
 * @param {object} how
 * @param {(allow: boolean, hadFocus: boolean) => (boolean|void)} how.onAnswer
 *   The person's answer. false: the ask is not waiting any more, and the
 *   card stays as it is.
 * @param {() => HTMLElement|null} how.typeTo Where the keyboard goes when
 *   someone starts typing on the card.
 */
export function askCard(ask, { onAnswer, typeTo }) {
  const words = askWords(ask);
  const card = el('div', 'ag-ask' + (words.replaces ? ' replaces' : ''));
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', words.title);
  card.appendChild(el('div', 'ag-ask-title', words.title));
  if (words.flag) card.appendChild(el('div', 'ag-ask-flag', words.flag));
  if (words.detail) card.appendChild(el('div', 'ag-ask-detail', words.detail));
  if (words.again) card.appendChild(el('div', 'ag-ask-detail ag-ask-again', WORDS.again));
  if (words.address) card.appendChild(el('div', 'ag-ask-address', words.address));
  let text = null;
  if (words.diff) {
    text = el('pre', 'ag-ask-text ag-ask-diff');
    for (const line of words.diff) {
      const kind = line === '…' ? 'gap' : line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : 'same';
      text.appendChild(el('span', kind, line));
    }
    text.setAttribute('aria-label', 'The change');
  } else if (words.text) {
    text = el('pre', 'ag-ask-text', words.text);
    text.setAttribute('aria-label', 'The text');
  }
  if (text) {
    text.tabIndex = 0;
    card.appendChild(text);
  }
  const answer = (allow) => {
    const hadFocus = card.contains(document.activeElement);
    if (onAnswer(allow, hadFocus) === false) return;
    card.remove();
  };
  const row = el('div', 'ag-ask-buttons');
  const no = el('button', 'btn-cancel', WORDS.deny);
  const yes = el('button', 'ag-primary', WORDS.allow);
  no.type = yes.type = 'button';
  no.addEventListener('click', () => answer(false));
  yes.addEventListener('click', () => answer(true));
  row.append(no, yes);
  card.appendChild(row);
  card._no = no;
  // Someone who starts typing while the focus is on the card means the
  // message box: the first letter takes the focus there. Space and Enter
  // stay the buttons' own.
  card.addEventListener('keydown', (e) => {
    if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey && e.target !== text) typeTo()?.focus();
  });
  return card;
}
