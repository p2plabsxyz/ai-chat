// The first time AI Chat opens on this computer: what it is, in a few lines.
// welcome.js draws it, the same file the other P2P apps have.
import { showWelcome } from './welcome.js'
import { isAiOff } from './ai-off.js'

const SHIELD_LOCK = '<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" fill="currentColor" viewBox="0 0 16 16"><path d="M5.338 1.59a61 61 0 0 0-2.837.856.48.48 0 0 0-.328.39c-.554 4.157.726 7.19 2.253 9.188a10.7 10.7 0 0 0 2.287 2.233c.346.244.652.42.893.533q.18.085.293.118a1 1 0 0 0 .101.025 1 1 0 0 0 .1-.025q.114-.034.294-.118c.24-.113.547-.29.893-.533a10.7 10.7 0 0 0 2.287-2.233c1.527-1.997 2.807-5.031 2.253-9.188a.48.48 0 0 0-.328-.39c-.651-.213-1.75-.56-2.837-.855C9.552 1.29 8.531 1.067 8 1.067c-.53 0-1.552.223-2.662.524zM5.072.56C6.157.265 7.31 0 8 0s1.843.265 2.928.56c1.11.3 2.229.655 2.887.87a1.54 1.54 0 0 1 1.044 1.262c.596 4.477-.787 7.795-2.465 9.99a11.8 11.8 0 0 1-2.517 2.453 7 7 0 0 1-1.048.625c-.28.132-.581.24-.829.24s-.548-.108-.829-.24a7 7 0 0 1-1.048-.625 11.8 11.8 0 0 1-2.517-2.453C1.928 10.487.545 7.169 1.141 2.692A1.54 1.54 0 0 1 2.185 1.43 63 63 0 0 1 5.072.56"/><path d="M9.5 6.5a1.5 1.5 0 0 1-1 1.415l.385 1.99a.5.5 0 0 1-.491.595h-.788a.5.5 0 0 1-.49-.595l.384-1.99a1.5 1.5 0 1 1 2-1.415"/></svg>'
const DISPLAY = '<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" fill="currentColor" viewBox="0 0 16 16"><path d="M0 4s0-2 2-2h12s2 0 2 2v6s0 2-2 2h-4q0 1 .25 1.5H12a.5.5 0 0 1 0 1H4a.5.5 0 0 1 0-1h1.75Q6 13 6 12H2s-2 0-2-2zm1 0v6c0 .265.105.52.293.707S1.735 11 2 11h12a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1H2a1 1 0 0 0-1 1"/></svg>'
const PAPERCLIP = '<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" fill="currentColor" viewBox="0 0 16 16"><path d="M4.5 3a2.5 2.5 0 0 1 5 0v9a1.5 1.5 0 0 1-3 0V5a.5.5 0 0 1 1 0v7a.5.5 0 0 0 1 0V3a1.5 1.5 0 1 0-3 0v9a2.5 2.5 0 0 0 5 0V5a.5.5 0 0 1 1 0v7a3.5 3.5 0 1 1-7 0z"/></svg>'
const GLOBE = '<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" fill="currentColor" viewBox="0 0 16 16"><path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8m7.5-6.923c-.67.204-1.335.82-1.887 1.855A8 8 0 0 0 5.145 4H7.5zM4.09 4a9.3 9.3 0 0 1 .64-1.539 7 7 0 0 1 .597-.933A7.03 7.03 0 0 0 2.255 4zm-.582 3.5c.03-.877.138-1.718.312-2.5H1.674a7 7 0 0 0-.656 2.5zM4.847 5a12.5 12.5 0 0 0-.338 2.5H7.5V5zM8.5 5v2.5h2.99a12.5 12.5 0 0 0-.337-2.5zM4.51 8.5a12.5 12.5 0 0 0 .337 2.5H7.5V8.5zm3.99 0V11h2.653c.187-.765.306-1.608.338-2.5zM5.145 12q.208.58.468 1.068c.552 1.035 1.218 1.65 1.887 1.855V12zm.182 2.472a7 7 0 0 1-.597-.933A9.3 9.3 0 0 1 4.09 12H2.255a7 7 0 0 0 3.072 2.472M3.82 11a13.7 13.7 0 0 1-.312-2.5h-2.49c.062.89.291 1.733.656 2.5zm6.853 3.472A7 7 0 0 0 13.745 12H11.91a9.3 9.3 0 0 1-.64 1.539 7 7 0 0 1-.597.933M8.5 12v2.923c.67-.204 1.335-.82 1.887-1.855q.26-.487.468-1.068zm3.68-1h2.146c.365-.767.594-1.61.656-2.5h-2.49a13.7 13.7 0 0 1-.312 2.5m2.802-3.5a7 7 0 0 0-.656-2.5H12.18c.174.782.282 1.623.312 2.5zM11.27 2.461c.247.464.462.98.64 1.539h1.835a7 7 0 0 0-3.072-2.472c.218.284.418.598.597.933M10.855 4a8 8 0 0 0-.468-1.068C9.835 1.897 9.17 1.282 8.5 1.077V4z"/></svg>'
const DOWNLOAD = '<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" fill="currentColor" viewBox="0 0 16 16"><path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5"/><path d="M7.646 11.854a.5.5 0 0 0 .708 0l3-3a.5.5 0 0 0-.708-.708L8.5 10.293V1.5a.5.5 0 0 0-1 0v8.793L5.354 8.146a.5.5 0 1 0-.708.708z"/></svg>'

export const AI_CHAT_WELCOME = {
  id: 'ai-chat',
  icon: 'peersky://static/assets/svg/ai-chat.svg',
  title: 'AI Chat',
  lead: 'Chat with AI models that run on your own devices.',
  points: [
    {
      icon: SHIELD_LOCK,
      title: 'Private and yours',
      body: 'Chats are kept on your devices, not on a server. With web search off, a model on this computer works with no internet, and only a question that needs the web, like news or weather, turns search back on.'
    },
    {
      icon: DISPLAY,
      title: 'Models on your devices',
      body: 'Models on your other computers work here too, over Wi-Fi or the internet. Automatic picks one for each question, or choose one in the model menu.'
    },
    {
      icon: GLOBE,
      title: 'Answers from the web',
      body: 'With web search on, the model decides when the web helps. Then DuckDuckGo gets your question and a few search words, finds pages, and the answer cites them as [1], [2]. Greetings and chats that need no web never leave. Turn on a VPN so DuckDuckGo and the sites don\'t see your IP address. The globe by the message box turns web search off.'
    },
    {
      icon: PAPERCLIP,
      title: 'Pictures and files',
      body: 'Attach pictures, PDFs, text and Office files, as many as you like. Models that read pictures see them too.'
    },
    {
      icon: DOWNLOAD,
      title: 'Get a model',
      body: 'Download one that fits this computer in Settings > AI / LLMs, or use one from your AI mesh.'
    }
  ],
  action: 'Start chatting'
}

/** The welcome's button when no model can answer yet, and where it goes. */
export const NO_MODEL_ACTION = 'Get a model in Settings > AI / LLMs'
export const SETTINGS_URL = 'peersky://settings/llm'

/**
 * Whether nothing can answer yet: no model on this computer or the AI
 * mesh, or AI turned off (window._llmBridge.models()).
 */
export function needsModel (info) {
  return !info || !Array.isArray(info.models) || info.models.length === 0
}

/** What the welcome says of a question kept in the message box. */
export const KEPT_QUESTION = 'Your question is waiting in the message box: get a model, then send it.'

/**
 * A question typed on the home page waits in the message box while no model
 * can answer it, and the welcome, shown over the page the first time, hides
 * the box: it says so under its lead. Whether it showed.
 */
export function welcomeKeepsQuestion () {
  const header = document.querySelector('.peersky-welcome:not(.is-leaving) .peersky-welcome__header')
  if (!header || header.querySelector('.peersky-welcome__kept')) return false
  const note = document.createElement('p')
  note.className = 'peersky-welcome__lead peersky-welcome__kept'
  note.style.marginTop = '8px'
  note.textContent = KEPT_QUESTION
  header.appendChild(note)
  return true
}

// With AI off the page is only a note: the welcome waits for AI to be on.
if (typeof document !== 'undefined' && !isAiOff()) {
  // With no model yet, the button goes straight to where one is got, in a
  // new tab, so AI Chat is here to come back to.
  let noModel = false
  const shown = showWelcome({
    ...AI_CHAT_WELCOME,
    onDone: () => { if (noModel) window.open(SETTINGS_URL, '_blank', 'noopener') }
  })
  if (shown && typeof window._llmBridge?.models === 'function') {
    Promise.resolve(window._llmBridge.models()).then((info) => {
      const button = document.querySelector('.peersky-welcome .peersky-welcome__action')
      if (!needsModel(info) || !button) return
      noModel = true
      button.textContent = NO_MODEL_ACTION
    }).catch(() => {})
  }
}
