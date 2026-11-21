// Messages sent while an answer is on its way. Until the model starts writing
// the answer (it waits, or it is still thinking), the answer starts over with
// every message, so one answer covers them all. Once it writes, it finishes,
// and the messages sent meanwhile get the next answer, together.

// Where an answer is: 'waiting' for its first word, 'thinking' (reasoning
// only so far) or 'writing' the answer itself.
export function phaseAfter (phase, { reasoning = '', answer = '' } = {}) {
  if (phase === 'writing' || String(answer).trim()) return 'writing'
  if (reasoning) return 'thinking'
  return phase || 'waiting'
}

/**
 * What a message sent now does to the answer on its way.
 * @param {string|null} phase null when no answer is on its way.
 * @returns {'send'|'restart'|'queue'}
 */
export function whenSent (phase) {
  if (!phase) return 'send'
  return phase === 'writing' ? 'queue' : 'restart'
}

// --- Following an answer down as it is written ---

// The person is at the bottom within this many pixels.
export const AT_BOTTOM = 24
// Jump to latest shows once this much is below.
export const JUMP_AFTER = 120

/**
 * Whether the list keeps following new words down, after a scroll. Scrolling
 * up lets go, however little: an answer growing under a small scroll must
 * not pull the view back. Reaching the bottom again takes hold. Words added
 * below (no scroll of the person's) change nothing.
 * @param {boolean} follow Whether it followed before.
 * @param {{ top: number, lastTop: number, gap: number }} scroll Where the
 *   list is now and was, and how much is below what shows.
 */
export function followAfterScroll (follow, { top, lastTop, gap }) {
  if (gap < AT_BOTTOM) return true
  if (top < lastTop) return false
  return follow
}
