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
 * up lets go, however little, also in the last few pixels: an answer growing
 * under a small scroll must not pull the view back. Reaching the bottom
 * again takes hold. Words added below (no scroll of the person's) change
 * nothing, and neither does the list getting shorter under the bottom.
 * @param {boolean} follow Whether it followed before.
 * @param {{ top: number, lastTop: number, gap: number }} scroll Where the
 *   list is now and was, and how much is below what shows.
 */
export function followAfterScroll (follow, { top, lastTop, gap }) {
  if (top < lastTop - 1 && gap > 1) return false
  if (gap < AT_BOTTOM) return true
  return follow
}

// Keys that scroll a page up.
const UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home'])

/**
 * Whether an input means the person is scrolling up, before the list has
 * moved: a wheel or trackpad turned up, a key that scrolls up (not typed
 * into a text box), or a finger moving down on the list. It lets go of the
 * bottom at once, so the next words cannot undo a scroll that has only
 * started (a smooth scroll is cut short when the list is moved under it).
 * @param {{ type: string, deltaY?: number, key?: string, shiftKey?: boolean,
 *   typing?: boolean, fromY?: number, toY?: number }} input
 */
export function scrollsUp ({ type, deltaY = 0, key = '', shiftKey = false, typing = false, fromY = 0, toY = 0 } = {}) {
  if (type === 'wheel') return deltaY < 0
  if (type === 'key') return !typing && (UP_KEYS.has(key) || (key === ' ' && shiftKey))
  if (type === 'touch') return toY - fromY > 2
  return false
}

/**
 * A message list that follows new words down by the rules above: AI Chat's
 * own chats and agent chats both use it, so they scroll alike.
 * @param {HTMLElement} list The list that scrolls.
 * @param {{ jump?: HTMLElement | null }} [options] jump: Jump to latest,
 *   shown while the person reads further up and new words come below.
 * @returns {{ down: () => void, toBottom: () => void, many: (draw: () => void) => void }}
 *   down: after new words, to the bottom only while it follows. toBottom: to
 *   the bottom, following again (a chat opened, the person's own message,
 *   Jump to latest). many: messages drawn all at once (a chat opened) follow
 *   down once, after them: each down() lays the whole list out again.
 */
export function followList (list, { jump = null } = {}) {
  let follow = true
  let held = false
  let lastTop = list.scrollTop
  let touchY = null
  const gap = () => list.scrollHeight - list.scrollTop - list.clientHeight
  const showJump = () => { if (jump) jump.hidden = follow || gap() < JUMP_AFTER }
  const letGo = (input) => { if (follow && scrollsUp(input)) follow = false }
  const toBottom = () => {
    follow = true
    list.scrollTop = list.scrollHeight
    showJump()
  }
  list.addEventListener('scroll', () => {
    const top = list.scrollTop
    follow = followAfterScroll(follow, { top, lastTop, gap: gap() })
    lastTop = top
    showJump()
  }, { passive: true })
  list.addEventListener('wheel', (e) => letGo({ type: 'wheel', deltaY: e.deltaY }), { passive: true })
  list.addEventListener('touchstart', (e) => { touchY = e.touches[0]?.clientY ?? null }, { passive: true })
  list.addEventListener('touchmove', (e) => {
    const y = e.touches[0]?.clientY
    if (touchY !== null && typeof y === 'number') letGo({ type: 'touch', fromY: touchY, toY: y })
    touchY = typeof y === 'number' ? y : touchY
  }, { passive: true })
  // Keys scroll the list while it shows, when nothing else has the focus or
  // the list does.
  const doc = list.ownerDocument
  doc.addEventListener('keydown', (e) => {
    const el = e.target
    if (!list.getClientRects().length) return
    if (el && el !== doc.body && el !== doc.documentElement && !list.contains(el)) return
    const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || ''))
    letGo({ type: 'key', key: e.key, shiftKey: e.shiftKey, typing })
  }, true)
  jump?.addEventListener('click', toBottom)
  const down = () => {
    if (held) return
    if (follow) list.scrollTop = list.scrollHeight
    else showJump()
  }
  return {
    down,
    many (draw) {
      held = true
      try {
        draw()
      } finally {
        held = false
      }
      down()
    },
    toBottom
  }
}
