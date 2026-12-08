// Asks for a picture that the AI mesh's askedToMake leaves to the text
// model, read here, where AI Chat knows the chat. askedToMake needs a
// picture word: "generate a cat in the snow" names none, and after a picture
// "make it blue", "now at night" or "one more with a dog" ask to change it.
// Each went to the text model, which wrote about a picture.
//
// Only asks are caught. A question, an ask for something written ("generate
// a list of names", "create a website", "generate code", "make a plan") and
// anything not plainly about a picture stay the model's: a miss only means
// the model answers as usual, so the patterns stay narrow. AI Chat takes
// one as a picture only when PeerSky can make it (llm-chat.js askOf).
// English, as the person's words are read here. No DOM here, so tests run it
// as it is (test/llm/ai-chat-pictures.test.js).

// A longer message is more than an ask for a picture; a change is a few words.
const MAX_CHARS = 300
const MAX_WORDS = 40
const MAX_CHANGE_WORDS = 14
// As AI Chat keeps a picture's words (media.js cleanMedia).
export const MAX_PROMPT = 500

const B = '(?<![\\p{L}\\p{N}])'
const E = '(?![\\p{L}\\p{N}])'
const words = (list) => new Set(list.split(/\s+/).filter(Boolean))

// What may come before an ask, and after it.
const LEAD = /^(?:(?:hey|hi|hello|ok|okay|alright|so|please|pls|plz|kindly|just|also|and|but|then|now|can you|could you|would you|will you|can u|could u|i want you to|i'd like you to|i would like you to|i need you to|let's|lets|go ahead and)\s+)*/i
const POLITE = /(?:can|could|would|will) (?:you|u)\s/i
const TAIL = /(?:\s+(?:please|pls|plz|thanks|thank you|for me))+$/i

// A question is about a picture, never an ask for one. "What about a dog?"
// and "how about at night?" after a picture are changes to it.
const QUESTION = new RegExp(B + '(?:what|whats|why|how|who|whom|whose|when|where|which)' + E + "|^(?:is|are|was|were|am|should|shall|may|might|has|have|had|isn't|aren't|don't|doesn't|didn't)" + E + '|^(?:do|does|did) (?:you|u|i|we|they|he|she)' + E, 'iu')
const HOW_ABOUT = /^(?:what|how) about\s+(.+)$/i

// Words for code, text art and prompts: what a model writes. As askedToMake's
// own (the SDK's lib/words textWork).
const TEXT_WORK = new RegExp(B + '(?:prompts?|programs?|programming|coding|python|plantuml|poems?|ascii|api|algorithms?|text art|typescript|tikz|tutorials?|svg|swift|scripts?|sql|steps|html|css|c\\+\\+|c#|code|components?|class(?:es)?|java(?:script)?|rust|react|regex|golang|kotlin|functions?|mermaid|latex|lyrics|emojis?|instructions)' + E, 'iu')
// Things written, not drawn: an ask that makes one asks for text.
const TEXT_THINGS = words(`
  list story poem essay letter email mail message text note summary report outline article post blog tweet thread
  caption bio biography resume cv proposal review critique analysis paragraph sentence word phrase line quote slogan
  tagline headline title name nickname username password passphrase pin key token id uuid guid hash number digit code
  string sequence table chart graph diagram flowchart spreadsheet csv json yaml xml query script program app
  application website site webpage page form template document doc pdf file folder database schema plan schedule
  timetable itinerary agenda routine workout diet recipe menu budget invoice receipt contract agreement policy guide
  lesson course curriculum syllabus quiz test exam question answer response reply explanation definition description
  translation synonym acronym mnemonic flashcard riddle joke pun haiku limerick sonnet speech dialogue dialog
  conversation interview screenplay plot character chapter book novel fable tale idea suggestion tip hint example
  problem exercise puzzle crossword sudoku equation formula proof solution hypothesis thesis abstract citation
  bibliography reference source overview comparison checklist todo task goal strategy roadmap timeline framework
  dataset data sample account profile address user game survey poll campaign ad advert advertisement pitch slide deck
  presentation newsletter announcement invitation greeting card wish toast vow eulogy prayer horoscope forecast
  prediction estimate calculation conversion cipher signature backstory lore business company brand startup product
  service container server repo repository branch commit cluster bucket endpoint webhook pipeline workflow module
  package library plugin extension variable array loop method interface event meeting reminder alarm calendar contact
  shortcut alias link url barcode qr backup tracker dashboard playlist detail info information approach option
  alternative challenge
  something anything everything nothing thing one way kind type version copy it this that these those them
`)
// "In Spanish" after a picture is about words, not the picture.
const LANGUAGES = words('english spanish french german italian portuguese dutch swedish polish ukrainian russian turkish arabic persian hindi marathi bengali urdu sanskrit chinese japanese korean thai vietnamese indonesian malay')
// Words that start an ask to write or find, never a change to a picture.
const TEXT_VERBS = words('tell write explain describe say list summarize summarise translate answer read search find look compare define calculate teach help show print copy save share send email')

// Words that end what is made and start where it is, what it does or what
// it is like: "a cat" of "a cat in the snow".
const LINKS = words(', of for about on in at with without to from by that which who where when as like using based and or but under over near inside outside behind above below between during through into onto across around against beside wearing holding riding sitting standing flying playing eating walking running made')
// Determiners and the like before what is made: "a", "some", "the".
const BEFORE = words('a an the some one two three four five six few couple another more my your its their this that')

// Words for a picture's look rather than what is in it: "turn it into a
// painting" changes its look, "make it a dog" what is in it.
const LOOKS = new RegExp(B + '(?:pictures?|images?|photos?|photographs?|paintings?|drawings?|sketch(?:es)?|illustrations?|cartoons?|anime|watercolou?rs?|oil|pixel art|renders?|3d|posters?|logos?|icons?|comics?|doodles?|artworks?|portraits?|wallpapers?|stickers?|style|version)' + E, 'iu')
const SWAP_TO = /^(?:a|an|one|two|three|some)\s/i
// Words a change may be made of alone: "blue", "darker and more realistic".
const ALONE = words(`
  red orange yellow green blue purple violet pink brown black white gray grey gold golden silver colorful colourful
  realistic photorealistic cartoon cartoonish anime cute scary spooky dark darker bright brighter light lighter vivid
  vintage retro futuristic minimalist minimal detailed simple simpler abstract surreal cinematic dreamy moody happy
  sad funny 3d 4k hd sharper softer warmer cooler bigger smaller larger closer wider taller older younger cuter
  scarier happier prettier nicer zoomed sunny snowy rainy foggy stormy
`)
const FILLERS = words('more less much very bit little even way too so really lot and a')

// The picture again: "one more", "another one", "try again", with a change
// after it or not ("one more with a dog").
const AGAIN_ALONE = /^(?:(?:re-?generate|generate|redo|retry|repeat)(?: (?:it|that|this|the (?:picture|image|photo)))?|(?:re-?draw|draw|paint|render) (?:it|that|this|the (?:picture|image|photo))|more)$/i
const AGAIN = /^(?:try (?:it )?again|(?:(?:generate|make|create|render|draw|paint|do|give me|show me|try)(?: me| us)?(?: it| that| this)? )?(?:another(?: one)?|one more(?: time)?|once more|again|a new one|a different one|the same(?: one| thing)?|same(?: one| thing)?))(?:[ ,]+(.+))?$/i
// "make it blue", "turn it into a painting", "draw it at night".
const EDIT = /^(?:make|turn|change|convert|transform|switch|draw|redraw|paint|render)\s+(?:it|this|that|them|the (?:picture|image|photo|drawing|one))(?:\s+(?:into|to|so it's|so it is|so they're|so they are))?\s+(.+)$/i
// "make a picture of it at night", "another picture of it".
const OF_IT = /^(?:(?:make|generate|create|draw|paint|render|give)(?: me| us)?\s+)?(?:a|an|another|one more|a new|the same)\s+(?:picture|image|photo|pic|version|one)\s+of\s+(?:it|this|that|them)(?:[ ,]+(.+))?$/i
// "make the sky purple", "change the background to a beach".
const EDIT_PART = /^(?:make|turn|change|color|colour|paint)\s+the\s+([\p{L}-]+)\s+(?:(?:into|to)\s+)?(.+)$/iu
// "add a hat", "remove the snow".
const ADD = /^(?:add|put|include|give (?:it|him|her|them))\s+(.+)$/i
const REMOVE = /^(?:remove|take out|take away|get rid of)\s+(.+)$/i
// "a dog instead", "make a dog instead".
const INSTEAD = /^(?:(?:make|generate|create|render|draw|paint|do|give)(?: me| us)?\s+)?(.+?)\s+instead(?:\s+of\s+.+)?$/i
// What says where, with what or how: "at night", "with a hat".
const MODIFIER = /^(?:at|in|on|with|without|under|over|inside|outside|near|during|from|as|wearing|holding|underwater)\s/i
// Ways of speaking that start the same way: "on the other hand".
const SAYING = /^(?:on the other hand|on second thought|in general|in short|in fact|in other words|in that case|in any case|in my opinion|at least|at all|at first|at last|at the moment|as well|as usual|as always|for example|for instance|by the way|with that)\b/i

// A new picture with no picture word: "generate a cat in the snow". Only
// these verbs: "make a cake" and "design a house" are as often text.
const NEW = /^(?:generate|create|render)(?:\s+(?:me|us|for me))?\s+(.+)$/i
const DETERMINER = /^(?:a|an|some|one|two|three|four|five|six|a few|a couple of|another|\d{1,2})\s+/i

function clean (text, max = MAX_CHARS + 1) {
  return String(text ?? '').slice(0, max).normalize('NFKC')
    .replace(/[‘’`´]/g, "'").replace(/[“”«»„"]/g, '').replace(/\s+/g, ' ').trim()
}

// The words of a text in lower case, a comma as a word of its own.
const tokens = (text) => text.toLowerCase().replace(/,/g, ' , ').split(/\s+/).filter(Boolean)

// Whether a word names a thing written, or a language: "stories" too.
function isText (word) {
  return [word, word.replace(/ies$/, 'y'), word.replace(/es$/, ''), word.replace(/s$/, '')].some((form) => TEXT_THINGS.has(form) || LANGUAGES.has(form))
}

// Whether what words make is a thing written: the words after any link,
// determiner or the like up to the next link ("a list" of "a list of
// names"), with what comes after "of" or "for" ("a set of questions", "a
// scene for my novel") and "about" after it ("a short one about cats").
function makesText (list) {
  let at = 0
  while (at < list.length && (LINKS.has(list[at]) || BEFORE.has(list[at]))) at++
  const start = at
  // A word in -ing after the first ends it too: "a cat reading a book".
  while (at < list.length && at - start < 6 && !LINKS.has(list[at]) && !(at > start && list[at].endsWith('ing') && !isText(list[at]))) at++
  const head = list.slice(start, at)
  if (!head.length || head.some(isText)) return true
  if (list[at] === 'about') return true
  return (list[at] === 'of' || list[at] === 'for') && list.slice(at + 1, at + 5).some(isText)
}

// Where a picture's words say where it is or what it does ("in the snow"
// of "a cat in the snow"), for a change of what is in it.
function sceneOf (prompt) {
  const list = prompt.split(' ')
  const at = list.findIndex((word, i) => i > 0 && LINKS.has(word.toLowerCase().replace(/,$/, '')))
  return at > 0 ? list.slice(at).join(' ').replace(/^,\s*/, '') : ''
}

// The words of a change without what joins it on ("at night" of "but at
// night"), '' for none ("like this"), or null when they ask for something
// written, ask a question, or are more than a change.
function changeOf (text) {
  const change = text.replace(/^(?:but|and|now|then|this time|just|only|maybe)\s+/i, '').replace(/^looks?\s+(?:like\s+)?/i, '').trim()
  const list = tokens(change)
  if (!list.length) return ''
  if (list.length > MAX_CHANGE_WORDS || QUESTION.test(change) || TEXT_WORK.test(change) || TEXT_VERBS.has(list[0])) return null
  if (/^(?:like )?(?:it|this|that|them)$/i.test(change)) return ''
  return makesText(list) ? null : change
}

// The picture before with a change: added to its words, or with `swap`, in
// place of what is in it ("a dog in the snow" of "make it a dog").
function joined (base, change, swap = false) {
  if (!change || base.toLowerCase().includes(change.toLowerCase())) return base
  const scene = sceneOf(base)
  return (swap ? change + (scene ? ' ' + scene : '') : base + ', ' + change).slice(0, MAX_PROMPT).trim()
}

// A change of what is in it, or of how it looks.
const swaps = (change) => SWAP_TO.test(change) && !LOOKS.test(change)

// A change to the picture before: what to make now, or null.
function followUp (ask, last, asked) {
  let m = HOW_ABOUT.exec(ask)
  if (m) {
    const change = changeOf(m[1])
    return change && (SWAP_TO.test(change) || MODIFIER.test(change + ' ') || allAlone(change)) ? joined(last, change, swaps(change)) : null
  }
  // Only "can you…" asks with a question mark: "at night?" asks about it.
  if (QUESTION.test(ask) || asked) return null
  if (allAlone(ask)) return joined(last, ask)
  if (AGAIN_ALONE.test(ask)) return last
  m = OF_IT.exec(ask) || AGAIN.exec(ask)
  if (m) {
    const change = m[1] ? changeOf(m[1]) : ''
    return change === null ? null : joined(last, change)
  }
  m = EDIT.exec(ask)
  if (m) {
    const change = changeOf(m[1])
    return change ? joined(last, change, swaps(change)) : null
  }
  m = EDIT_PART.exec(ask)
  if (m && !isText(m[1].toLowerCase()) && !BEFORE.has(m[1].toLowerCase())) {
    const change = changeOf(m[2])
    return change ? joined(last, change + ' ' + m[1]) : null
  }
  m = ADD.exec(ask) || REMOVE.exec(ask)
  if (m) {
    const change = changeOf(m[1])
    return change ? joined(last, (ADD.test(ask) ? 'with ' : 'without ') + change) : null
  }
  m = INSTEAD.exec(ask)
  if (m) {
    const change = changeOf(m[1])
    return change ? joined(last, change, swaps(change)) : null
  }
  if (MODIFIER.test(ask + ' ') && !SAYING.test(ask)) {
    const change = changeOf(ask)
    return change ? joined(last, change) : null
  }
  return null
}

// Words that only say how it looks: "blue", "much darker".
function allAlone (text) {
  const list = tokens(text).filter((word) => word !== ',')
  return list.length > 0 && list.every((word) => ALONE.has(word) || FILLERS.has(word)) && list.some((word) => ALONE.has(word))
}

/**
 * The words to make a picture from, when a message asks for one in a way
 * askedToMake leaves to the text model, or null.
 * @param {string} text The person's message.
 * @param {{ last?: string }} [chat] last: the words of the picture that
 *   answered the message before, '' when that answer was not a picture.
 * @returns {string | null} "a cat in the snow" of "generate a cat in the
 *   snow"; "a cat in the snow, at night" of "now at night" after that one.
 */
export function pictureAsk (text, { last = '' } = {}) {
  const said = askIn(text)
  if (!said) return null
  const m = NEW.exec(said.ask)
  // "generate a dog instead" after a picture is a change to it.
  if (m && !said.asked && !(last && INSTEAD.test(said.ask))) {
    const det = DETERMINER.exec(m[1])
    if (det && !TEXT_WORK.test(m[1]) && !makesText(tokens(m[1].slice(det[0].length)))) return m[1].slice(0, MAX_PROMPT).trim()
  }
  return changeIn(said, last)
}

/**
 * The picture before, changed as a message asks, or null. For an ask
 * askedToMake reads as one for a picture but whose words point at the one
 * before: "turn it into a painting", "draw it again".
 * @param {string} text The person's message.
 * @param {string} last The words of the picture that answered before.
 */
export function pictureChange (text, last) {
  const said = askIn(text)
  return said ? changeIn(said, last) : null
}

// The ask in a message, without what is said around it, and whether it was
// asked as a question; null for more than one short sentence.
function askIn (text) {
  const said = clean(text)
  if (!said || said.length > MAX_CHARS || said.split(' ').length > MAX_WORDS) return null
  const plain = said.replace(/[.!?…]+$/, '').trim()
  if (/[.!?;:…]/.test(plain)) return null
  const lead = LEAD.exec(plain)[0]
  const rest = plain.slice(lead.length)
  const ask = rest.slice(0, rest.length - (TAIL.exec(rest)?.[0].length || 0)).replace(/^[,\s]+|[,\s]+$/g, '')
  return ask ? { ask, asked: /\?$/.test(said) && !POLITE.test(lead) } : null
}

function changeIn ({ ask, asked }, last) {
  const base = clean(last, MAX_PROMPT)
  return base ? followUp(ask, base, asked) : null
}

/**
 * The words PeerSky is asked with for such a picture: an ask askedToMake
 * reads as one, so PeerSky says where it can be made (llm-intent).
 * @param {string} prompt
 */
export function askedAs (prompt) {
  return 'generate a picture of ' + String(prompt ?? '').slice(0, MAX_PROMPT)
}
