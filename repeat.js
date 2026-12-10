// Small models can get stuck writing the same thing over and over: one emoji
// a thousand times, the same line, the same sentence. AI Chat checks the end
// of an answer as it comes and stops it when it loops, keeping the first
// copy. The checks look only at the end, a few thousand characters, so they
// cost little per frame. Lines in code repeat for good reasons, so code is
// checked only for one short stretch written hundreds of times on end, such
// as "0.000..." with no end. Tables, lists and rules of dashes repeat their
// markup, not their words, so they pass.

// How much of the end is looked at.
const TAIL = 4000
// The longest repeating stretch looked for, in characters.
const MAX_PERIOD = 400
// A run of a stretch this long or shorter (an emoji, a word with a space)
// counts as a loop at this many copies.
const SHORT = 4
const SHORT_COPIES = 24
// A phrase or sentence, at this many copies.
const PHRASE_COPIES = 6
// A long stretch (a paragraph), at this many copies.
const LONG = 60
const LONG_COPIES = 4
// Never less than this much repeated text.
const MIN_REPEATED = 60
// The same line this many times in a row.
const LINE_COPIES = 5
// In code: a stretch this long or shorter, written out to this many
// characters. No code needs that; a rule of dashes is a line, not 600.
const CODE_PERIOD = 8
const CODE_RUN = 600

const FENCE = /^ {0,3}(?:`{3,}|~{3,})/
// Words, numbers or emoji: something said, not markup.
const SAYS = /[\p{L}\p{N}\p{Extended_Pictographic}]/u

// Where the code blocks are: an index past which the text is inside an
// unclosed one, or -1.
function openFenceAt (text) {
  let open = -1
  let at = 0
  for (const line of text.split('\n')) {
    if (FENCE.test(line)) open = open === -1 ? at : -1
    at += line.length + 1
  }
  return open
}

// How many times the last `period` characters repeat back to back at the
// end of s, and where that run starts.
function copiesAtEnd (s, period) {
  const end = s.length
  let start = end - period
  if (start < 0) return { copies: 0, start: end }
  let copies = 1
  while (start - period >= 0 && s.startsWith(s.slice(end - period, end), start - period)) {
    start -= period
    copies++
  }
  // A copy that differs only in how it starts ("\n\nThis..." where the
  // others are " This...") belongs to the run too.
  let from = start
  while (from > 0 && start - from < period - 1 && s[from - 1] === s[from - 1 + period]) from--
  if (start - from >= Math.floor(period / 2)) return { copies: copies + 1, start: from }
  return { copies, start }
}

function needed (period) {
  if (period <= SHORT) return SHORT_COPIES
  if (period >= LONG) return LONG_COPIES
  return PHRASE_COPIES
}

// Lines as a list item or a plain line say them: "3. Hello" and "Hello"
// are the same line.
function lineKey (line) {
  return line.trim().replace(/^(?:[-*+]|\d{1,4}[.)])\s+/, '').trim()
}

function sameLines (text, base) {
  const lines = text.split('\n')
  // A line still being written is not counted yet.
  if (lines.length && lines[lines.length - 1] !== '') lines.pop()
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  if (lines.length < LINE_COPIES) return null
  const key = lineKey(lines[lines.length - 1])
  if (key.length < 2 || !SAYS.test(key) || /^\|.*\|$/.test(key)) return null
  let first = lines.length - 1
  let copies = 0
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].trim()) continue
    if (lineKey(lines[i]) !== key) break
    copies++
    first = i
  }
  if (copies < LINE_COPIES) return null
  // Cut after the first copy's line.
  let at = 0
  for (let i = 0; i <= first; i++) at += lines[i].length + 1
  return { at: base + at, kind: 'line' }
}

// Inside an unclosed code block: only a run of one short stretch, from
// what was said before it, counts.
function codeRun (all) {
  const base = Math.max(0, all.length - TAIL)
  const s = all.slice(base).replace(/\s+$/, '')
  for (let period = 1; period <= CODE_PERIOD; period++) {
    const { copies, start } = copiesAtEnd(s, period)
    if (copies * period < CODE_RUN || !/\S/.test(s.slice(s.length - period))) continue
    return { at: base + start + period, kind: 'run' }
  }
  return null
}

/**
 * Where to cut an answer that loops, or null when it does not.
 * @param {string} text The answer so far.
 * @returns {{ at: number, kind: 'run' | 'line' } | null} at: the index to
 *   cut at, after the first copy of what repeats.
 */
export function repeatCut (text) {
  const all = String(text ?? '')
  if (all.length < MIN_REPEATED) return null
  // Inside an unclosed code block only a runaway run is.
  const fence = openFenceAt(all)
  if (fence !== -1) return codeRun(all)
  const base = Math.max(0, all.length - TAIL)
  const tail = all.slice(base)
  const s = tail.replace(/\s+$/, '')
  for (let period = 1; period <= Math.min(MAX_PERIOD, Math.floor(s.length / 2)); period++) {
    const { copies, start } = copiesAtEnd(s, period)
    if (copies < needed(period) || copies * period < MIN_REPEATED) continue
    const unit = s.slice(s.length - period)
    if (!SAYS.test(unit)) continue
    // Inside a closed code block: not a loop.
    const before = all.slice(0, base + start)
    if (openFenceAt(before) !== -1) continue
    return { at: base + start + period, kind: 'run' }
  }
  const line = sameLines(tail, base)
  if (line && openFenceAt(all.slice(0, line.at)) === -1) return line
  return null
}

/** What the answer says under itself when it was stopped for looping. */
export const REPEAT_NOTE = 'Stopped: the model kept repeating itself.'
