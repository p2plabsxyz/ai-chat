// The emoji picker under an agent's picture field (agents-ui.js): every
// emoji PeerChat has, found by its words. What is typed in the field
// searches them; an emoji typed or pasted there is the picture as it is.

// PeerChat's list, served with PeerSky: { emoji: [words] }.
export const EMOJI_LIST_URL = 'peersky://p2p/peerchat/lib/emojilib-emoji-en-US.json';
export const MAX_QUERY = 64;
const MAX_WORD = 64;

/** [{ emoji, words }] from PeerChat's list, anything else left out. */
export function emojiEntries(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const out = [];
  for (const [emoji, words] of Object.entries(raw)) {
    if (!emoji || emoji.length > 16 || !Array.isArray(words)) continue;
    out.push({ emoji, words: words.filter((w) => typeof w === 'string' && w.length <= MAX_WORD) });
  }
  return out;
}

/**
 * The emoji for what is typed, as PeerChat finds them: by itself or a word
 * that has it. Those with a word that starts with it come first, so "cat"
 * finds the cats before "education".
 */
export function findEmoji(entries, query) {
  const q = typeof query === 'string' ? query.trim().toLowerCase().slice(0, MAX_QUERY) : '';
  if (!q) return entries;
  const first = [];
  const then = [];
  for (const entry of entries) {
    const words = entry.words.map((w) => w.toLowerCase());
    if (entry.emoji === q || words.some((w) => w.startsWith(q) || w.includes('_' + q))) first.push(entry);
    else if (words.some((w) => w.includes(q))) then.push(entry);
  }
  return [...first, ...then];
}

/** Whether what is typed has an emoji in it, so it is a picture, not a search. */
export function hasEmoji(text) {
  return typeof text === 'string' && /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u.test(text);
}

let loaded = null;
function loadEntries() {
  loaded ||= fetch(EMOJI_LIST_URL)
    .then((r) => (r.ok ? r.json() : null))
    .then(emojiEntries)
    .catch(() => []);
  return loaded;
}

/**
 * The picker for `field`: opened by `button`, by a click in the field or
 * by typing in it, closed by Escape, a pick, or a click elsewhere.
 * onPick(emoji) takes the emoji picked. fallback: the emoji to show when
 * PeerChat's list cannot be read.
 */
export function emojiPicker({ field, button, onPick, fallback = [] }) {
  const panel = document.createElement('div');
  panel.className = 'emoji-panel';
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'Emoji');
  panel.hidden = true;
  let entries = null;

  const cells = () => [...panel.querySelectorAll('.emoji-cell')];
  const draw = () => {
    if (!entries) return;
    const found = findEmoji(entries, hasEmoji(field.value) ? '' : field.value);
    if (!found.length) {
      const none = document.createElement('div');
      none.className = 'emoji-none';
      none.textContent = 'No emoji found';
      panel.replaceChildren(none);
      return;
    }
    panel.replaceChildren(...found.map(({ emoji, words }) => {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'emoji-cell';
      cell.tabIndex = -1;
      cell.textContent = emoji;
      const name = (words[0] || emoji).replaceAll('_', ' ');
      cell.title = name;
      cell.setAttribute('aria-label', name);
      return cell;
    }));
  };
  // A click anywhere else closes it.
  const outside = (e) => {
    if (!panel.contains(e.target) && e.target !== field && !button.contains(e.target)) close();
  };
  const open = async () => {
    if (!panel.hidden) { draw(); return; }
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', outside);
    if (!entries) {
      const all = await loadEntries();
      entries = all.length ? all : fallback.map((emoji) => ({ emoji, words: [] }));
    }
    draw();
  };
  const close = () => {
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside);
  };
  const pick = (emoji) => {
    field.value = emoji;
    onPick(emoji);
    close();
    field.focus();
  };

  panel.id = 'emoji-panel-' + Math.random().toString(36).slice(2, 9);
  button.setAttribute('aria-controls', panel.id);
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('click', () => (panel.hidden ? open() : close()));
  field.addEventListener('click', open);
  field.addEventListener('input', open);
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
    // The first emoji found is picked, and the editor's form is not sent.
    else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      const first = cells()[0];
      if (!panel.hidden && first && !hasEmoji(field.value)) pick(first.textContent);
    } else if (e.key === 'ArrowDown' && !panel.hidden) { e.preventDefault(); cells()[0]?.focus(); }
  });
  panel.addEventListener('click', (e) => {
    const cell = e.target.closest?.('.emoji-cell');
    if (cell) pick(cell.textContent);
  });
  // Arrows move between emoji, a row at a time up and down; Escape goes
  // back to the field.
  panel.addEventListener('keydown', (e) => {
    const all = cells();
    const at = all.indexOf(document.activeElement);
    if (at < 0) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); field.focus(); return; }
    const row = all.findIndex((c) => c.offsetTop !== all[0].offsetTop);
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -(row > 0 ? row : all.length), ArrowDown: row > 0 ? row : all.length }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = all[at + step];
    if (next) next.focus();
    else if (step < 0) field.focus();
  });
  return { panel, open, close };
}
