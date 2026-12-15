// What the browser tab says, and the window with it: the name of the chat
// on screen, so two AI Chat tabs can be told apart. AI Chat's own chat gives
// one (llm-chat.js); an agent's chat shown over it gives its own
// (agents-ui.js), and once that is left, AI Chat's shows again. No DOM but
// the page's title, so tests run it as it is (test/llm/ai-chat-tab-title.test.js).

export const CHAT_TITLE = 'AI Chat';

// Long enough to tell two chats apart, short enough for a tab, as P2PMD's
// note titles are.
const MAX_TAB_TITLE = 48;

// A chat's name: the one it was given, else its first question, as the
// list of chats shows it, else the first file it was asked about. A new
// chat, and an incognito one, which is kept under no name, is "AI Chat".
export function chatTitle({ name = '', question = '', file = '', incognito = false } = {}) {
  if (incognito) return CHAT_TITLE;
  // Names kept by older versions began with the pin of a pinned chat.
  const text = [name, question, file]
    .map((part) => String(part || '').replace(/^\u{1F4CC}\s*/u, '').replace(/\s+/g, ' ').trim())
    .find(Boolean) || '';
  if (text.length > MAX_TAB_TITLE) return `${text.slice(0, MAX_TAB_TITLE).trimEnd()}...`;
  return text || CHAT_TITLE;
}

const shown = { chat: CHAT_TITLE, agent: null };

// AI Chat's own chat's name.
export function showChatTitle(title) {
  shown.chat = title || CHAT_TITLE;
  draw();
}

// An agent's chat's name while one is on screen, null once it is left.
export function showAgentTitle(title) {
  shown.agent = title === null ? null : title || CHAT_TITLE;
  draw();
}

function draw() {
  const title = shown.agent ?? shown.chat;
  if (document.title !== title) document.title = title;
}
