// What a new chat shows: four things to ask, picked at random from these, and
// one line on where chats go. The PeerSky ones are answered from PeerSky's
// docs (src/llm/help.js in PeerSky).

export const SUGGESTIONS = [
  { title: 'Make slides in P2PMD', prompt: 'How do I make slides in P2PMD?' },
  { title: 'Share a folder', prompt: 'How do I share a folder from this computer with Hyperdrive?' },
  { title: 'Use my other computer', prompt: 'How do I use a model on my other computer with the AI mesh?' },
  { title: 'Link my phone', prompt: 'How do I link my phone to PeerSky on this computer?' },
  { title: 'Play my own music', prompt: 'How do I play my own music in PeerTunes?' },
  { title: 'Chat with no server', prompt: 'How does PeerChat work without a server?' },
  { title: 'Open a torrent', prompt: 'How do I open a magnet link in PeerSky?' },
  { title: 'Explain it simply', prompt: 'Explain how public-key encryption works, in simple words.' },
  { title: 'Peer to peer, explained', prompt: 'What is peer-to-peer networking, and how is it different from using a server?' },
  { title: 'Write an email', prompt: 'Help me write a short, friendly email asking to move a meeting to next week.' },
  { title: 'Plan dinners', prompt: 'Plan five simple vegetarian dinners for a week, with one shopping list.' },
  { title: 'Make a study plan', prompt: 'Make a two-week study plan to learn the basics of Python.' },
  { title: 'Name ideas', prompt: 'Suggest ten names for a small community library.' },
  { title: 'Write a function', prompt: 'Write a JavaScript function that removes duplicate items from an array, and explain it.' },
  { title: 'Explain a regex', prompt: 'Write a regular expression that matches dates like 2026-11-17, and explain each part.' },
  { title: 'Translate a phrase', prompt: 'Translate "Where is the train station?" into Spanish, French and Japanese.' },
  { title: 'Pack for a hike', prompt: 'Make a packing checklist for a three-day hiking trip.' },
  // Asks about the person: the model asks one short question first (ASK_FIRST).
  { title: 'Plan a hike', prompt: 'Plan a day hike for me.' },
  { title: 'Plan a weekend away', prompt: 'Help me plan a weekend trip.' },
  { title: 'Pick a gift', prompt: 'Help me pick a birthday gift for a friend.' },
  { title: 'Dinner tonight', prompt: 'What should I cook tonight?' },
  { title: 'Start running', prompt: 'Make me a plan to start running.' },
  { title: 'Compare two tools', prompt: 'Compare SQLite and PostgreSQL for a small app, in a short table.' },
  { title: 'Practice an interview', prompt: 'Ask me three common job interview questions, one at a time, and give feedback on each answer.' },
  { title: 'Write a haiku', prompt: 'Write a haiku about the first snow of winter.' },
  { title: 'Find big files', prompt: 'How do I find the 10 largest files in a folder from the terminal?' },
  { title: 'Explain an error', prompt: 'What does ECONNREFUSED mean, and how do I fix it?' },
  { title: 'Turn notes into a table', prompt: 'Turn this into a table: Alice 30 Paris, Bob 25 Berlin, Chen 35 Tokyo.' },
  { title: 'Kinder words', prompt: 'Rewrite this to sound kinder: "You missed the deadline again."' }
]

// An ask that depends on the person ("plan a hike trip", "recommend a
// laptop") gets one short question first, then an answer for what they
// said. AI Chat decides by the words, not the model, so simple questions
// are never met with a question, whatever the model's size: the line below
// joins the system prompt only for such an ask.
export const ASK_FIRST =
  'The person has not said what you need to know to answer this well. ' +
  'Reply with one short, friendly question asking for it (for example where they are, when, how many people, their budget, or their level or taste), and nothing else. ' +
  'Do not answer yet.'

// For the answer to the person's reply, so small models do not ask again.
export const ANSWER_NOW = 'The person has answered your question. Give the answer for exactly those details now. Do not ask anything more.'

/**
 * Whether a question is the person's reply to the one question asked
 * first: the question before it was an ask-first one, and the model
 * answered it (with its question).
 * @param {{ before?: string, beforeAnswer?: string, lastAnswer?: string }} chat
 *   before: the question before this one; beforeAnswer: the answer before
 *   that; lastAnswer: the model's reply to `before`.
 */
export function answersAsk ({ before = '', beforeAnswer = '', lastAnswer = '' } = {}) {
  return String(lastAnswer ?? '').trim() !== '' && asksFirst(before, { lastAnswer: beforeAnswer })
}

const PERSONAL = new RegExp('^(?:(?:hey|hi|hello|ok|okay|please|pls|can you|could you|would you|i want you to|i need you to)[\\s,]+)*(?:' + [
  'plan (?:a|an|my|our|me a|us a|the) (?:[\\p{L}-]+ ){0,3}(?:trip|trips|hike|hikes|trek|vacation|holiday|holidays|weekend|day|night|evening|party|wedding|date|visit|workout|workouts|diet|meals?|menu|budget|route|journey|getaway|tour|honeymoon|picnic|outing|event|dinner|lunch|birthday|move|garden|schedule|routine)\\b',
  '(?:recommend|suggest)(?: me| us)? (?:a|an|some|a few|the best|good) (?!.*\\b(?:names?|titles?|ideas?|words?)\\b)',
  'help (?:me|us) (?:to )?(?:plan|pick|choose|decide|find|buy|get|pack|prepare|start)\\b',
  'what should (?:i|we) (?:cook|eat|make|wear|buy|read|watch|do|get|visit|see|learn|pack|bring|play|listen to|name)\\b',
  'where should (?:i|we) (?:go|eat|stay|travel|live|move|start)\\b',
  'which (?:[\\p{L}-]+ ){1,3}should (?:i|we)\\b',
  '(?:make|create|build|give|write)(?: me| us) an? (?:[\\p{L}-]+ )?(?:plan|schedule|routine|itinerary|budget|workout|diet|meal plan|reading list|packing list)\\b',
  '(?:find|pick|choose|book|order) (?:me|us) (?:a|an|some)\\b',
  '(?:plan|pick|choose|recommend|suggest|find|book|order|buy)\\b.{1,60} for (?:me|us)$'
].join('|') + ')', 'u')

/**
 * Whether a question is the person's own plan or choice with too little
 * said to answer it well, so the model asks one short question first.
 * Short asks only: one that already gives details ("... for two beginners
 * near Pune on Sunday") is answered. Never twice in a row: after the
 * model has asked, the person's reply is answered.
 * @param {string} question
 * @param {{ lastAnswer?: string, files?: boolean }} [chat] The answer before
 *   this question, and whether files came with it.
 */
export function asksFirst (question, { lastAnswer = '', files = false } = {}) {
  const text = String(question ?? '').normalize('NFKC').toLowerCase().replace(/[‘’`´]/g, "'").replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '')
  if (!text || files || text.length > 120) return false
  if (/\?\s*$/.test(String(lastAnswer ?? '').trim())) return false
  // Details given: numbers, a price, or many words.
  if (/\d|[$€£₹¥]/.test(text) || text.split(' ').length > 10) return false
  // A place named: answered (with a map and the web), not asked about.
  // Whole words are ruled out, not names that start like them: "to Goa",
  // "in Bethlehem", "near Theni".
  if (/\b(?:in|near|around|to) (?!(?:start|get|be|do|go|make|learn|buy|eat|cook|read|watch|lose|gain|run|the|a|an|my|me|us|our)\b)[\p{L}]{3,}/u.test(text)) return false
  return PERSONAL.test(text)
}

/**
 * `count` different suggestions at random.
 * @param {number} [count]
 * @param {() => number} [random] Math.random, or a fixed one in tests.
 */
export function pickSuggestions (count = 4, random = Math.random, pool = SUGGESTIONS) {
  const list = pool.slice()
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list.slice(0, count)
}

/**
 * Where chats go, in a line or two, true for the way AI is set up.
 * @param {{ builtin?: boolean, publicMesh?: boolean, incognito?: boolean, web?: boolean }} setup
 *   builtin: PeerSky's own engine and AI mesh, rather than another server.
 *   publicMesh: questions may go to strangers' devices on the public mesh.
 *   incognito: this chat is kept nowhere.
 *   web: web search is on.
 */
export function trustLine ({ builtin = true, publicMesh = false, incognito = false, web = false } = {}) {
  const kept = incognito ? 'Nothing in this chat is saved, and memory is neither read nor written.' : ''
  const search = 'When the web helps, web search sends your question and a few search words to DuckDuckGo and opens the pages it finds. ' +
    'Turn on a VPN so DuckDuckGo and the sites don\'t see your IP address.'
  // With the globe off, a question that needs the web still turns it on.
  const off = 'Only a question that needs the web, like news or weather, turns web search on.'
  if (!builtin || publicMesh) {
    const first = builtin
      ? 'The public mesh is on, so questions may go to other people\'s computers. Your files, pictures and AI memory never do.'
      : 'Answers come from the AI server set in Settings > AI / LLMs.'
    const where = builtin ? 'Chats are kept on your devices.' : 'Chats are kept on this computer.'
    return [kept, first, web ? search : '', kept ? '' : where].filter(Boolean).join(' ')
  }
  if (web) return `${kept || 'Chats stay on your devices.'} ${search}`
  const where = 'A model on this computer works with no internet, and your other computers can answer over Wi-Fi or the internet.'
  return `${kept || 'Chats stay on your devices and are yours.'} ${where} ${off}`
}

// Which services an answer points people to: private, open ones, and
// PeerSky's own apps where they fit. Every answer gets this line (typed,
// spoken and from the web, in the system prompt that each of them starts
// from): a small model named big tech maps when asked for directions. Told
// only to "pick private, open ones", Qwen3.5 0.8B still named them in 4 of
// 20 answers; with these words, in none of 20 typed and 16 spoken. Told to
// use PeerSky's apps "where they fit", it used Hyperdrive for maps. The
// example names no place: with "the station" in it, Qwen3.5 4B told 2 of 20
// people asking where the Eiffel Tower or Big Ben is to "search for the
// station in DuckDuckGo Maps"; with "it", none of 20.
export const SERVICES =
  'For maps, places and directions, always point to DuckDuckGo Maps, for example: "Search for it in DuckDuckGo Maps." For search, DuckDuckGo. ' +
  'Never name maps, search, chat or file services from big tech companies, not even as an example. ' +
  'For notes, chat, sharing files or music, point to PeerSky\'s own apps: P2PMD, PeerChat, Hyperdrive and PeerTunes.'

// Asks whose answer may point to a service: places, ways and trips, apps
// and tools, sharing, chat, music and notes. Only these get SERVICES: in
// every prompt, it sent 2 of 18 answers to everyday asks ("pick a gift",
// "a study plan") to PeerSky's apps, which none of them did without it.
const SERVICE_ASKS = new RegExp('\\b(?:' + [
  'maps?', 'directions?', 'routes?', 'navigat\\w*', 'get (?:to|from)', 'go (?:to|from)', 'reach', 'near me', 'nearby', 'closest', 'where (?:is|are)', 'address',
  'trips?', 'travel\\w*', 'hikes?', 'hiking', 'visit\\w*', 'tours?',
  'apps?', 'applications?', 'software', 'tools?', 'services?', 'websites?', 'sites?', 'search engines?', 'search for', 'browsers?',
  'share', 'sharing', 'send', 'transfer', 'upload', 'back ?up', 'cloud', 'storage',
  'music', 'songs?', 'playlists?', 'listen to', 'stream\\w*', 'chat with', 'messag\\w*', 'video calls?', 'notes?', 'note-taking', 'documents?'
].join('|') + ')\\b', 'i')

/** Whether an answer to this question may point to a service (SERVICES). */
export function servicesAsked (question) {
  return SERVICE_ASKS.test(String(question ?? '').slice(0, 2000))
}

/** Under Thinking when no words have come for a while (llm-chat.js). */
export const SLOW_NOTE = 'Local models run on your devices, so this can take a little longer. Thanks for waiting.'

// How long with no words before SLOW_NOTE shows. Longer when the model may
// still be loading: the first answer on this page, another model, or none
// for a while (the engine lets an idle model go).
export const SLOW_AFTER = 10000
export const SLOW_LOADING_AFTER = 20000
export const WARM_FOR = 5 * 60000

/**
 * @param {{ lastWordsAt?: number, sameModel?: boolean, now?: number }} last
 *   lastWordsAt: when the last answer's first words came; sameModel: the
 *   same model is asked now.
 */
export function slowAfter ({ lastWordsAt = 0, sameModel = false, now = Date.now() } = {}) {
  const warm = lastWordsAt > 0 && sameModel && now - lastWordsAt >= 0 && now - lastWordsAt < WARM_FOR
  return warm ? SLOW_AFTER : SLOW_LOADING_AFTER
}
