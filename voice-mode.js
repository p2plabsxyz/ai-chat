// Voice mode: a calm full view over the chat where the person talks and AI
// Chat talks back. It listens, writes down what was said, asks the model
// the way a typed question goes (web search as set), and reads the answer
// aloud a sentence at a time as it streams. Talking while it speaks stops
// it and it listens. Saying "bye", "hang up" or "end the call" ends it
// (call-end.js). Everything runs on this computer: speech to text, voice
// detection and the voice are PeerSky's (src/llm/voice).
//
// The circle follows how loud the person is while it listens, and how loud
// the answer is while it speaks; it breathes slowly while it thinks.

import { sizeText } from './attachments.js'
import { callEnd } from './call-end.js'
import { liveMarkdown, renderMarkdown } from './markdown.js'
import { Mic, Player, RATE, SentenceFeed, speechLang } from './voice.js'
import { WRITING } from './status.js'
import { linkCitations } from './web.js'

// Voice detection gets the microphone a quarter second at a time.
const FEED_SAMPLES = Math.round(RATE * 0.25)
// Talking this many feeds in a row while it speaks stops it.
const INTERRUPT_FEEDS = 2
// PCM kept for what is being said, at most.
const KEEP_SAMPLES = RATE * 40

// While the person talks, what they have said so far is written down again
// every so often and shown, until they stop and it is written down whole.
// Speech to text has no partial results of its own, so each pass reads the
// words so far again: at least LIVE_MIN of them, at most the last LIVE_MAX.
// A pass waits LIVE_EVERY after the last one began, and three times as long
// as the last one took on a slow computer, so it never takes more than a
// third of the time from a model answering meanwhile.
export const LIVE_EVERY = 800
export const LIVE_MIN = RATE * 0.5
export const LIVE_MAX = RATE * 12
// Voice detection hears talking a little after it starts.
const LIVE_LEAD = RATE * 0.8
// What was said in full is written down from half a second before voice
// detection noticed it, never from the stretch before, to a quarter second
// after, as the phone does (VoiceEngine.swift): it notices quiet words
// late, and the first of them went ("is the capital of France." for a
// question said quietly that began "What").
const LEAD_IN = RATE * 0.5
const TAIL = RATE * 0.25

/** When the next pass over the words so far may start, after one that began at `at` and took `took` ms. */
export function nextLiveAt (at, took = 0) {
  return at + Math.max(LIVE_EVERY, 3 * (Number(took) > 0 ? Number(took) : 0))
}

/**
 * The stretch to write down for the words so far, or null when there is too
 * little yet: from where the talking began, at most the last LIVE_MAX.
 * @param {number} from Where the talking began, in samples.
 * @param {number} end Where what was kept ends.
 */
export function liveStretch (from, end) {
  if (!(end - from >= LIVE_MIN)) return null
  return { start: Math.max(from, end - LIVE_MAX), end }
}

// What the model is told for a question asked in voice mode, where the
// answer is read aloud as it comes, and how long that answer may be: a
// spoken reply is a few sentences, and a long one only kept the person
// waiting.
export const VOICE_ANSWERS = 'The person is talking with you out loud, and your answer is read to them by a voice. Answer in one to three short sentences of plain speech. No lists, headings, tables or code. ' +
  'You cannot open apps, press buttons or change settings in PeerSky. When asked to, say so in one short sentence, then say how they can do it.'
export const VOICE_MAX_TOKENS = 256

export const VOICE_SETUP = 'Voice mode needs a speech to text model and a voice on this computer. Get them in Settings > AI / LLMs, under Voice.'

/**
 * What voice mode needs that is not here yet, from PeerSky's voice status:
 * [] when it can start. Kinds: 'stt', 'tts', or 'engine' when this computer
 * or build has no voice at all. Voice detection ships with PeerSky.
 */
export function missingForVoice (status) {
  if (!status || status.available !== true) return ['engine']
  const has = (kind) => (status.packs || []).some((p) => p.installed && p.kind === kind)
  const missing = []
  if (!has('stt')) missing.push('stt')
  if (!has('tts')) missing.push('tts')
  return missing
}

/**
 * What the setup note says: only what is missing. With `message`, PeerSky's
 * own words for a computer that cannot do voice at all ("Voice needs macOS
 * 15 or later. Update macOS to use it.").
 */
export function voiceSetupText (missing, message = '') {
  const list = Array.isArray(missing) ? missing : []
  if (list.includes('engine')) {
    const why = typeof message === 'string' ? message.trim().slice(0, 200) : ''
    return why || 'Voice mode does not run on this computer. Settings > AI / LLMs says why, under Voice.'
  }
  const stt = list.includes('stt')
  const tts = list.includes('tts')
  if (stt && tts) return VOICE_SETUP
  if (stt) return 'Voice mode needs a speech to text model on this computer. Get one in Settings > AI / LLMs, under Voice.'
  if (tts) return 'Voice mode needs a voice on this computer. Get one in Settings > AI / LLMs, under Voice.'
  return ''
}

/**
 * What voice mode offers to download right there when something is missing:
 * the speech to text model PeerSky recommends for this computer and its
 * default voice, only the ones not here yet. null when nothing is missing,
 * this computer cannot do voice, or PeerSky names no pack to get.
 * @param {object} status PeerSky's voice status.
 * @returns {{ packs: Array<{ id: string, kind: string, name: string, bytes: number }>, bytes: number, label: string, lines: string[] } | null}
 */
export function voiceDownloadPlan (status) {
  const missing = missingForVoice(status)
  if (!missing.length || missing.includes('engine')) return null
  const all = Array.isArray(status.packs) ? status.packs : []
  const packs = []
  for (const kind of missing) {
    const id = status.recommended?.[kind]
    const pack = all.find((p) => p && p.id === id && p.kind === kind && !p.installed)
    if (!pack || typeof pack.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(pack.id)) return null
    packs.push({ id: pack.id, kind, name: String(pack.name || pack.title || pack.id).slice(0, 80), bytes: Number(pack.bytes) > 0 ? Number(pack.bytes) : 0 })
  }
  const bytes = packs.reduce((n, p) => n + p.bytes, 0)
  const size = sizeText(bytes)
  return {
    packs,
    bytes,
    label: size ? `Download voice (${size})` : 'Download voice',
    lines: packs.map((p) => `${p.kind === 'stt' ? 'Speech to text' : 'Voice'}: ${p.name}${p.bytes ? ` (${sizeText(p.bytes)})` : ''}`)
  }
}

/** How far a download of several packs is, 0 to 1: `done` bytes of packs already here, plus this one's. */
export function downloadShare (plan, done, progress) {
  if (!plan?.bytes) return 0
  const now = Number(progress?.received) > 0 ? Number(progress.received) : 0
  return Math.max(0, Math.min(1, (done + now) / plan.bytes))
}

/** The words under the circle for a state. */
export function stateText (state) {
  return {
    starting: 'Starting…',
    listening: 'Listening…',
    hearing: 'Listening…',
    thinking: 'Thinking…',
    speaking: 'Speaking…',
    muted: 'Microphone off',
    setup: 'Voice is not set up yet',
    downloading: 'Getting voice…'
  }[state] || ''
}

// What voice mode says itself while a picture is made for a spoken
// question, and once it shows in the chat or could not be made, in each
// language the voice speaks (src/llm/voice/catalog.js SUPERTONIC_LANGUAGES),
// as PeerSky on the phone says them. Whisper's Portuguese is Brazil's.
export const VOICE_LINES = {
  making: {
    en: 'Making the picture.',
    ar: 'جارٍ إنشاء الصورة.',
    bg: 'Създавам изображението.',
    cs: 'Vytvářím obrázek.',
    da: 'Laver billedet.',
    de: 'Das Bild wird erstellt.',
    el: 'Δημιουργώ την εικόνα.',
    es: 'Creando la imagen.',
    et: 'Teen pilti.',
    fi: 'Teen kuvaa.',
    fr: 'Création de l’image.',
    hi: 'तस्वीर बन रही है।',
    hr: 'Izrađujem sliku.',
    hu: 'Készítem a képet.',
    id: 'Membuat gambar.',
    it: 'Sto creando l’immagine.',
    ja: '画像を生成しています。',
    ko: '그림을 만들고 있어요.',
    lt: 'Kuriu paveikslėlį.',
    lv: 'Veidoju attēlu.',
    nl: 'De afbeelding wordt gemaakt.',
    pl: 'Tworzę obraz.',
    pt: 'Criando a imagem.',
    ro: 'Creez imaginea.',
    ru: 'Создаю изображение.',
    sk: 'Vytváram obrázok.',
    sl: 'Ustvarjam sliko.',
    sv: 'Skapar bilden.',
    tr: 'Resim oluşturuluyor.',
    uk: 'Створюю зображення.',
    vi: 'Đang tạo ảnh.'
  },
  ready: {
    en: 'The picture is ready in the chat.',
    ar: 'الصورة جاهزة في الدردشة.',
    bg: 'Изображението е готово в чата.',
    cs: 'Obrázek je hotový v chatu.',
    da: 'Billedet er klar i chatten.',
    de: 'Das Bild ist fertig und im Chat.',
    el: 'Η εικόνα είναι έτοιμη στη συνομιλία.',
    es: 'La imagen está lista en el chat.',
    et: 'Pilt on vestluses valmis.',
    fi: 'Kuva on valmis keskustelussa.',
    fr: 'L’image est prête dans la discussion.',
    hi: 'तस्वीर चैट में तैयार है।',
    hr: 'Slika je spremna u razgovoru.',
    hu: 'A kép kész, ott van a csevegésben.',
    id: 'Gambar sudah siap di obrolan.',
    it: 'L’immagine è pronta nella chat.',
    ja: '画像ができました。チャットにあります。',
    ko: '그림이 채팅에 준비됐어요.',
    lt: 'Paveikslėlis paruoštas pokalbyje.',
    lv: 'Attēls ir gatavs tērzēšanā.',
    nl: 'De afbeelding staat klaar in de chat.',
    pl: 'Obraz jest gotowy na czacie.',
    pt: 'A imagem está pronta na conversa.',
    ro: 'Imaginea este gata în chat.',
    ru: 'Изображение готово и уже в чате.',
    sk: 'Obrázok je hotový v chate.',
    sl: 'Slika je pripravljena v klepetu.',
    sv: 'Bilden är klar i chatten.',
    tr: 'Resim sohbette hazır.',
    uk: 'Зображення готове й уже в чаті.',
    vi: 'Ảnh đã sẵn sàng trong cuộc trò chuyện.'
  },
  failed: {
    en: 'The picture could not be made.',
    ar: 'تعذّر إنشاء الصورة.',
    bg: 'Изображението не можа да бъде създадено.',
    cs: 'Obrázek se nepodařilo vytvořit.',
    da: 'Billedet kunne ikke laves.',
    de: 'Das Bild konnte nicht erstellt werden.',
    el: 'Δεν ήταν δυνατό να δημιουργηθεί η εικόνα.',
    es: 'No se pudo crear la imagen.',
    et: 'Pilti ei õnnestunud teha.',
    fi: 'Kuvaa ei voitu tehdä.',
    fr: 'L’image n’a pas pu être créée.',
    hi: 'तस्वीर नहीं बन सकी।',
    hr: 'Sliku nije bilo moguće izraditi.',
    hu: 'A képet nem sikerült elkészíteni.',
    id: 'Gambar tidak bisa dibuat.',
    it: 'Non è stato possibile creare l’immagine.',
    ja: '画像を生成できませんでした。',
    ko: '그림을 만들지 못했어요.',
    lt: 'Paveikslėlio sukurti nepavyko.',
    lv: 'Attēlu neizdevās izveidot.',
    nl: 'De afbeelding kon niet worden gemaakt.',
    pl: 'Nie udało się utworzyć obrazu.',
    pt: 'Não foi possível criar a imagem.',
    ro: 'Imaginea nu a putut fi creată.',
    ru: 'Не удалось создать изображение.',
    sk: 'Obrázok sa nepodarilo vytvoriť.',
    sl: 'Slike ni bilo mogoče ustvariti.',
    sv: 'Bilden kunde inte skapas.',
    tr: 'Resim oluşturulamadı.',
    uk: 'Не вдалося створити зображення.',
    vi: 'Không thể tạo ảnh.'
  }
}

/**
 * One of VOICE_LINES in the language the person spoke (a Whisper code),
 * else in English, with the language to say it in.
 * @returns {{ text: string, lang: string }}
 */
export function voiceLine (key, heard = '') {
  const lines = VOICE_LINES[key] || {}
  const lang = typeof heard === 'string' && Object.prototype.hasOwnProperty.call(lines, heard) ? heard : 'en'
  return { text: lines[lang] || '', lang }
}

/** Text worth sending: words, not a cough written down as "(cough)". */
export function heardWords (text) {
  const s = String(text ?? '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()
  return /[\p{L}\p{N}]/u.test(s) && s.length >= 2 ? s : ''
}

// Whisper's slips, never what a person said: as someone started to talk,
// voice mode showed "XXXXAAAAAAAAACAXAXAX" or "Draw a picture of a picture
// of a picture of ..." for a moment. One letter five times running, or two
// to four of them four times; the same words four times running (one
// word, five times); in writing with no spaces, the same few characters
// four times running; or more than anyone says in the time. A word said
// twice or three times ("one plus one plus one plus one") is no slip. The
// same rule as PeerSky on the phone (app/ai/voice/speech-text.mjs).
const LETTER_RUN = /(\p{L})\1{4,}|(\p{L}{2,4})\2{3,}/u
// Scripts written with no spaces between words.
const NO_SPACE_LETTER = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}]'
const NO_SPACES = new RegExp(NO_SPACE_LETTER, 'u')
const CHARACTER_LOOP = new RegExp(`(${NO_SPACE_LETTER}[^\\s\\p{P}\\p{N}]{1,11}?)\\1{3,}`, 'u')
// Letters a second, spaces left out: fast speech is about 15.
const MOST_PER_SECOND = 25
const LONGEST_LOOP = 12

const plainWord = (word) => word.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '')

// The first place the same words come over and over: where, how many words, how many times.
function wordLoop (words) {
  const plain = words.map(plainWord)
  for (let size = 1; size <= LONGEST_LOOP; size++) {
    const need = size === 1 ? 5 : 4
    for (let at = 0; at + size * need <= plain.length; at++) {
      // Words, not numbers or signs: "1 + 1 + 1 + 1" is a question.
      if (!plain.slice(at, at + size).some((word) => /\p{L}/u.test(word))) continue
      let times = 1
      while (at + (times + 1) * size <= plain.length && plain.slice(at + times * size, at + (times + 1) * size).join(' ') === plain.slice(at, at + size).join(' ')) times++
      if (times >= need) return { at, size, times }
    }
  }
  return null
}

/** Whether text Whisper wrote is one of its slips. seconds: how much audio it came from, if known. */
export function speechSlip (text, seconds = 0) {
  const s = String(text ?? '').trim()
  if (!s) return false
  if (LETTER_RUN.test(s) || CHARACTER_LOOP.test(s.replace(/\s+/g, ''))) return true
  if (wordLoop(s.split(/\s+/))) return true
  const length = Number(seconds) > 0 ? s.replace(/\s+/g, '').length : 0
  return length > MOST_PER_SECOND * Number(seconds) + 20
}

/**
 * What was said in full, without Whisper's slips: words said over and over
 * once, and no letter runs (the word they are in goes; in writing with no
 * spaces, the run is said once).
 */
export function withoutSlips (text) {
  let words = String(text ?? '').split(/\s+/).filter(Boolean)
    .map((word) => (LETTER_RUN.test(word) && NO_SPACES.test(word) ? word.replace(new RegExp(LETTER_RUN.source, 'gu'), (run, one, few) => one || few) : word))
    .filter((word) => word && !LETTER_RUN.test(word))
  for (let loop = wordLoop(words); loop; loop = wordLoop(words)) {
    words = [...words.slice(0, loop.at + loop.size), ...words.slice(loop.at + loop.size * loop.times)]
  }
  return words.map((word) => word.replace(new RegExp(CHARACTER_LOOP.source, 'gu'), '$1')).join(' ')
}

function el (tag, cls, text) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text) node.textContent = text
  return node
}

/**
 * @param {object} hooks
 * @param {HTMLElement} hooks.root Where the view goes (the chat panel).
 * @param {() => object|null} hooks.voice PeerSky's voice calls.
 * @param {(text: string) => Promise} hooks.send Sends a question as typed.
 * @param {() => void} hooks.stopAnswer Stops the answer on its way.
 * @param {() => Promise} hooks.whenIdle Resolves once no answer is on its way.
 * @param {(tap: object|null) => void} hooks.setTap Hears each answer as it comes.
 * @param {(text: string, options?: object) => void} hooks.say A short line to the person.
 * @param {(question: string) => boolean|Promise<boolean>} [hooks.add] Puts the longer
 *   question in place of the spoken one on its way and starts its answer
 *   over; false when it cannot.
 * @param {Function} [hooks.Mic] [hooks.Player] The microphone and the player (voice.js); tests give their own.
 */
export function createVoiceMode ({ root, voice, send, stopAnswer, whenIdle, setTap, say = () => {}, add = null, Mic: MicKind = Mic, Player: PlayerKind = Player }) {
  let view = null
  let open = false
  let state = 'starting'
  let mic = null
  let player = null
  let session = null
  let muted = false
  let heardLang = ''
  // What the microphone gave, since listening began: chunks with where
  // each starts, in samples, as voice detection counts them.
  let chunks = []
  let fed = 0
  let batch = []
  let batchLength = 0
  let feeding = Promise.resolve()
  let talking = 0
  // The words being said, shown as they are heard: where the talking began,
  // and the pass over them on its way (live words, above).
  let live = null
  // Where the last stretch voice detection found ended: talking after it is new.
  let heardTo = 0
  // Stretches being written down now.
  let saying = 0
  // The answer being spoken: its sentences in line, and whether it ended.
  let speech = null
  // Talk stopped the answer being said, and no question went since.
  let cut = false
  let level = 0
  let frame = 0
  let onKey = null

  const parts = {}

  function build () {
    view = el('div', 'voice-mode')
    view.setAttribute('role', 'dialog')
    view.setAttribute('aria-modal', 'true')
    view.setAttribute('aria-label', 'Voice mode')
    const top = el('div', 'vm-top')
    top.append(el('span', 'vm-title', 'Voice mode'), el('span', 'vm-hint', 'Esc to end'))
    const stage = el('div', 'vm-stage')
    parts.orb = el('div', 'vm-orb')
    parts.orb.setAttribute('aria-hidden', 'true')
    parts.orb.appendChild(el('div', 'vm-orb-core'))
    parts.state = el('div', 'vm-state')
    parts.state.setAttribute('role', 'status')
    parts.state.setAttribute('aria-live', 'polite')
    // The note typed chat shows when no words come for a while (start.js
    // SLOW_NOTE), under the words, without moving the circle.
    parts.slow = el('p', 'vm-slow')
    parts.slow.hidden = true
    const words = el('div', 'vm-words')
    words.append(parts.state, parts.slow)
    stage.append(parts.orb, words)
    const captions = el('div', 'vm-captions')
    parts.heard = el('p', 'vm-heard')
    parts.said = el('div', 'vm-said md')
    // A picture the answer made, small: it is in the chat too.
    parts.picture = el('img', 'vm-picture')
    parts.picture.hidden = true
    parts.setup = el('p', 'vm-setup')
    parts.setup.hidden = true
    captions.append(parts.heard, parts.said, parts.picture, parts.setup)
    const controls = el('div', 'vm-controls')
    parts.mute = button('Mute', './assets/svg/mic-off.svg', () => setMuted(!muted))
    parts.stop = button('Stop', './assets/svg/stop.svg', () => interrupt())
    parts.end = button('End', './assets/svg/x.svg', () => close())
    parts.end.classList.add('vm-end')
    controls.append(parts.mute, parts.stop, parts.end)
    view.append(top, stage, captions, controls)
    root.appendChild(view)
  }

  function button (label, icon, onclick) {
    const b = el('button', 'vm-btn')
    b.type = 'button'
    b.setAttribute('aria-label', label)
    b.title = label
    const i = el('span', 'icon')
    i.setAttribute('aria-hidden', 'true')
    i.style.setProperty('--icon', `url(${icon})`)
    b.append(i, el('span', 'vm-btn-text', label))
    b.addEventListener('click', onclick)
    return b
  }

  function setState (next) {
    state = next
    if (!view) return
    view.dataset.state = next
    parts.state.textContent = stateText(next)
    if (next !== 'thinking') showSlow('')
    parts.stop.disabled = !(next === 'speaking' || next === 'thinking')
  }

  // The circle follows the level, eased so it does not jitter.
  function animate () {
    const target = state === 'speaking' ? (player?.level ?? level) : (state === 'listening' || state === 'hearing') && !muted ? level : 0
    const current = Number(view?.style.getPropertyValue('--level') || 0)
    const eased = current + (target - current) * 0.35
    view?.style.setProperty('--level', eased.toFixed(3))
    frame = open ? requestAnimationFrame(animate) : 0
  }

  async function start () {
    const v = voice()
    let status = null
    try { status = await v?.status() } catch {}
    const missing = missingForVoice(status)
    if (missing.length) {
      showSetup(status, missing)
      return
    }
    parts.setup.hidden = true
    parts.mute.disabled = false
    // Speech to text loads its model on first use, which takes a while the
    // first time: it loads now, on half a second of silence, while the
    // microphone starts.
    Promise.resolve(v.transcribe({ pcm: new Int16Array(RATE / 2).buffer, language: 'en' })).catch(() => {})
    player = new PlayerKind({
      onLevel: (l) => { if (player) player.level = l },
      onIdle: () => idle()
    })
    mic = new MicKind({
      onLevel: (l) => { level = l },
      onChunk: (pcm) => hear(pcm)
    })
    try {
      await mic.start()
    } catch (err) {
      say('Voice mode could not use the microphone.' + (err?.name === 'NotAllowedError' ? ' Allow it for AI Chat in the site panel by the address bar.' : ''), { long: true })
      close()
      return
    }
    if (!open) { mic.stop(); return }
    try {
      session = (await v.listenStart({ minSilence: 0.7, minSpeech: 0.25, maxSpeech: 30 })).id
    } catch (err) {
      say(String(err?.message || err).replace(/^Error invoking remote method '[^']*': (Error: )?/, ''), { long: true })
      close()
      return
    }
    setState('listening')
  }

  // Something voice mode needs is not here. What is missing, and when
  // PeerSky names what to get (a speech to text model for this computer
  // and the default voice), one button that downloads it right here, with
  // its progress and Cancel; then voice mode starts. Settings stays a link
  // away for other voices and models.
  function showSetup (status, missing, problem = '') {
    setState('setup')
    parts.mute.disabled = true
    parts.setup.hidden = false
    parts.setup.textContent = ''
    const plan = typeof voice()?.download === 'function' ? voiceDownloadPlan(status) : null
    const text = voiceSetupText(missing, status?.message)
    const line = el('span', 'vm-setup-text')
    if (plan) {
      line.textContent = text.replace(/ Get (?:them|one) in Settings > AI \/ LLMs, under Voice\.$/, '')
    } else {
      const [before, after] = text.split('Settings > AI / LLMs')
      line.append(before)
      if (after !== undefined) line.append(settingsLink(), after)
    }
    parts.setup.append(line)
    if (!plan) return
    const list = el('ul', 'vm-packs')
    for (const item of plan.lines) list.appendChild(el('li', '', item))
    const get = el('button', 'vm-get', plan.label)
    get.type = 'button'
    get.addEventListener('click', () => download(plan))
    const more = el('span', 'vm-more')
    more.append('Other voices and models are in ', settingsLink(), '.')
    parts.setup.append(list, get)
    if (problem) parts.setup.append(el('span', 'vm-problem', problem))
    parts.setup.append(more)
    get.focus({ preventScroll: true })
  }

  function settingsLink () {
    const a = el('a', 'vm-link', 'Settings > AI / LLMs')
    a.href = 'peersky://settings/llm'
    a.target = '_blank'
    a.rel = 'noopener'
    return a
  }

  // Downloads the packs one after another, with one bar for all of them.
  // Cancel stops the one on its way; packs already here stay.
  let getting = null
  async function download (plan) {
    const v = voice()
    if (!v || getting) return
    const job = { plan, pack: null, done: 0, stopped: false, off: null }
    getting = job
    setState('downloading')
    parts.setup.textContent = ''
    const label = el('span', 'vm-setup-text', 'Downloading voice…')
    const bar = el('progress', 'vm-progress')
    bar.max = 1
    bar.value = 0
    bar.setAttribute('aria-label', 'Voice download')
    const cancel = el('button', 'vm-cancel', 'Cancel')
    cancel.type = 'button'
    cancel.addEventListener('click', () => {
      job.stopped = true
      if (job.pack) Promise.resolve(v.cancelDownload(job.pack)).catch(() => {})
    })
    parts.setup.append(label, bar, cancel)
    const show = (progress) => {
      const share = downloadShare(plan, job.done, progress)
      bar.value = share
      label.textContent = `Downloading voice… ${Math.round(share * 100)}% of ${sizeText(plan.bytes) || 'it'}`
    }
    job.off = typeof v.onDownload === 'function'
      ? v.onDownload((data) => { if (getting === job && data && data.pack === job.pack && !data.done && !data.error && !data.stopped) show(data) })
      : null
    let problem = ''
    try {
      for (const pack of plan.packs) {
        if (job.stopped || !open) break
        job.pack = pack.id
        show(null)
        await v.download(pack.id)
        job.done += pack.bytes
      }
    } catch (err) {
      if (!job.stopped) problem = 'The download did not finish: ' + String(err?.message || err).replace(/^Error invoking remote method '[^']*': (Error: )?/, '').slice(0, 160)
    }
    try { job.off?.() } catch {}
    getting = null
    if (!open) return
    if (job.stopped || problem) {
      let status = null
      try { status = await v.status() } catch {}
      const missing = missingForVoice(status)
      if (missing.length) { showSetup(status, missing, problem); return }
    }
    // Everything is here: voice mode starts.
    parts.setup.hidden = true
    setState('starting')
    start()
  }

  // A chunk from the microphone: kept, and given to voice detection a
  // quarter second at a time.
  function hear (pcm) {
    if (!open || muted || !session) return
    chunks.push({ at: fed + batchLength, pcm })
    batch.push(pcm)
    batchLength += pcm.length
    let kept = chunks.reduce((n, c) => n + c.pcm.length, 0)
    while (kept > KEEP_SAMPLES && chunks.length > 1) kept -= chunks.shift().pcm.length
    if (batchLength < FEED_SAMPLES) return
    const all = new Int16Array(batchLength)
    let at = 0
    for (const b of batch) { all.set(b, at); at += b.length }
    batch = []
    fed += batchLength
    batchLength = 0
    const id = session
    feeding = feeding.then(async () => {
      if (!open || id !== session) return
      let result
      try {
        result = await voice().listenFeed(id, all.buffer)
      } catch {
        return
      }
      onDetect(result)
    })
  }

  function onDetect ({ speaking, segments } = {}) {
    if (speaking) {
      talking++
      if (state === 'listening') setState('hearing')
      if (talking >= INTERRUPT_FEEDS) {
        // Talking over the answer stops it. Talking before any of it was
        // said holds it back: what the person says may join the question.
        if (state === 'speaking') {
          interrupt({ listen: true })
          cut = true
        } else if (speech && !speech.spoken) speech.held = true
      }
    } else {
      talking = 0
      if (state === 'hearing') setState('listening')
    }
    for (const seg of segments || []) said(seg)
    // Quiet again with nothing being written down: the answer goes on.
    if (!speaking && !saying && speech?.held) release(speech)
    // The words so far show while the person talks. Talking too short to
    // be a stretch of speech puts back what showed before.
    if (speaking && state !== 'speaking') hearLive()
    else if (!speaking && live && !segments?.length) endLive(true)
  }

  // Where what the microphone gave ends, in samples.
  function keptEnd () {
    const last = chunks[chunks.length - 1]
    return last ? last.at + last.pcm.length : 0
  }

  // A pass over the words said so far, when the last one is done and long
  // enough ago (nextLiveAt): they show in place of the last question.
  function hearLive () {
    const end = keptEnd()
    // Said before any of the answer was: the words so far show after the question they may join.
    const base = speech && !speech.spoken ? speech.question : ''
    if (!live) live = { from: Math.max(heardTo, end - LIVE_LEAD, 0), next: 0, busy: false, shown: false, before: parts.heard.textContent, base }
    const mine = live
    if (mine.busy || Date.now() < mine.next) return
    const span = liveStretch(mine.from, end)
    if (!span) return
    mine.busy = true
    const began = Date.now()
    const pcm = stretch(span)
    Promise.resolve(voice().transcribe({ pcm: pcm.buffer, language: heardLang || 'auto' }))
      .then((result) => {
        const words = heardWords(result?.text)
        // Whisper's slips never show: the words before stay.
        if (live !== mine || !open || !words || speechSlip(words, pcm.length / RATE)) return
        // A new question: the last answer goes once its words show.
        if (!mine.shown && !mine.base) clearSaid()
        mine.shown = true
        parts.heard.textContent = mine.base ? `${mine.base} ${words}` : words
        parts.heard.classList.add('live')
      })
      .catch(() => {})
      .finally(() => {
        mine.busy = false
        mine.next = nextLiveAt(began, Date.now() - began)
      })
  }

  // The words so far stop showing; back: what showed before them returns.
  function endLive (back = false) {
    if (back && live?.shown) parts.heard.textContent = live.before
    live = null
    parts.heard?.classList.remove('live')
  }

  // The PCM of a stretch voice detection found, from what was kept.
  function stretch ({ start, end }) {
    const out = new Int16Array(Math.max(0, end - start))
    for (const c of chunks) {
      const from = Math.max(start, c.at)
      const to = Math.min(end, c.at + c.pcm.length)
      if (to > from) out.set(c.pcm.subarray(from - c.at, to - c.at), from - start)
    }
    return out
  }

  async function said (seg) {
    // What is written down (LEAD_IN, TAIL).
    const span = { start: Math.min(seg.start, Math.max(seg.start - LEAD_IN, heardTo, chunks[0]?.at ?? 0)), end: Math.max(seg.end, Math.min(seg.end + TAIL, keptEnd())) }
    heardTo = Math.max(heardTo, seg.end)
    // The words so far keep showing until the whole stretch is written down.
    const shown = live
    live = null
    if (seg.end - seg.start < RATE * 0.2) {
      live = shown
      endLive(true)
      return
    }
    const pcm = stretch(span)
    if (state !== 'speaking') setState('thinking')
    let result
    saying++
    try {
      result = await voice().transcribe({ pcm: pcm.buffer, language: 'auto' })
    } catch (err) {
      saying--
      say(String(err?.message || err).replace(/^Error invoking remote method '[^']*': (Error: )?/, ''), { long: true })
      if (shown?.shown && !live && open) parts.heard.textContent = shown.before
      if (speech?.held && !saying && !talking) release(speech)
      if (state === 'thinking' && !speech) setState('listening')
      return
    }
    saying--
    const words = heardWords(withoutSlips(result?.text))
    if (!open) return
    if (!live) parts.heard.classList.remove('live')
    if (!words) {
      if (shown?.shown && !live) parts.heard.textContent = shown.before
      if (speech?.held && !saying && !talking) release(speech)
      if (state === 'thinking' && !speech) setState('listening')
      return
    }
    heardLang = typeof result.language === 'string' ? result.language : heardLang
    // "Bye", "end the call", "that's all": voice mode ends, with no answer
    // that only pretends to. "Stop" stops the answer that was coming or
    // being said, and said with none, ends it too. Not when they talk on.
    const ending = talking ? '' : callEnd(words)
    if (ending === 'end' || (ending === 'stop' && !speech && !cut)) {
      close()
      return
    }
    if (ending === 'stop') {
      parts.heard.textContent = words
      cut = false
      interrupt({ listen: true })
      return
    }
    // Said before any of the answer was: the words join the question.
    if (speech && !speech.spoken && typeof add === 'function') {
      await join(words, span)
      return
    }
    parts.heard.textContent = words
    clearSaid()
    await ask(words, span.start)
  }

  // A spoken question and its answer as it comes: the answer's sentences in
  // line, whether it ended, and whether any of it was said yet. While the
  // person talks (held), nothing is said: their words may join the question.
  // from: where the question's first stretch starts, in samples.
  function begin (question, from) {
    cut = false
    setState('thinking')
    const mine = { question, from, queue: [], busy: false, ended: false, feed: new SentenceFeed(), text: '', playing: null, spoken: false, held: talking >= INTERRUPT_FEEDS || saying > 0, wake: null, making: false, step: '' }
    // Settles true once the answer begins to be said, false when it never
    // will be: AI Chat keeps it only then (llm-chat.js runInference).
    let settle = null
    mine.heard = new Promise((resolve) => { settle = resolve })
    mine.settle = (value) => { settle?.(value); settle = null }
    speech = mine
    setTap({
      heard: mine.heard,
      // AI Chat's note that the models run on the person's devices, while
      // no words have come for a while; '' once they come.
      slow (text) {
        if (speech === mine && (state === 'thinking' || !text)) showSlow(text)
      },
      // What the answer does meanwhile, in typed chat's words (status.js):
      // "Searching the web for ...", under the circle while it thinks.
      step (text) {
        if (speech !== mine) return
        mine.step = typeof text === 'string' ? text : ''
        if (state === 'thinking' && parts.state) parts.state.textContent = mine.step || stateText(state)
      },
      // A picture is being made for the question: voice mode says so, once,
      // and thinks meanwhile, saying under the circle how far it is (step).
      making () {
        if (speech !== mine || mine.making) return
        mine.making = true
        own(mine, 'making')
      },
      delta (text) {
        if (speech !== mine) return
        if (state === 'thinking' && parts.state) parts.state.textContent = WRITING
        mine.text += text
        showSaid(mine.text, true)
        for (const sentence of mine.feed.push(text)) line(mine, sentence)
      },
      // The words so far were the model's thinking, not its answer (a
      // server that sends thinking inside the answer, known only at its
      // closing tag): what is still in line is not said, and the answer
      // starts over.
      restart () {
        if (speech !== mine) return
        mine.queue.length = 0
        mine.feed = new SentenceFeed()
        mine.text = ''
        showSaid('', true)
      },
      // sources: a web answer's, which its [n] open, as in the chat.
      // picture: the one it made ({ src, width, height, alt }), said to be
      // in the chat and shown small here, in place of its words.
      end ({ answer, aborted, sources, picture } = {}) {
        if (speech !== mine) return
        setTap(null)
        if (aborted) { mine.settle(false); return }
        if (typeof picture?.src === 'string' && picture.src) {
          own(mine, 'ready', picture)
        } else if (mine.making && !mine.text && !answer) {
          // Being made, and none came: said too, never left to wait.
          own(mine, 'failed')
        } else {
          if (mine.text || answer) showSaid(mine.text || answer, false, sources)
          if (!mine.text && answer) for (const sentence of mine.feed.push(answer)) line(mine, sentence)
        }
        for (const sentence of mine.feed.flush()) line(mine, sentence)
        mine.ended = true
        idle()
      }
    })
    return mine
  }

  // Sends what was said as a question, and speaks the answer as it comes.
  async function ask (words, from = -1) {
    interrupt({ listen: false })
    await whenIdle()
    if (!open) return
    const mine = begin(words, from)
    try {
      await send(words)
    } catch {
      setTap(null)
      mine.settle(false)
      if (speech === mine) { speech = null; setState('listening') }
    }
  }

  // Words said before any of the answer was: they join the question, and
  // its answer starts over with all of it (hooks.add), so one answer covers
  // it. Both stretches are written down again as one when they were kept:
  // a few words on their own are often heard wrong ("about octopuses" came
  // out as "about Dr. Pussis"). When they cannot join, they go as a
  // question of their own.
  async function join (words, seg) {
    const was = speech
    speech = null
    setTap(null)
    release(was)
    showSlow('')
    if (was.playing) Promise.resolve(voice()?.speakStop(was.playing)).catch(() => {})
    player?.stop()
    let question = `${was.question} ${words}`
    parts.heard.textContent = question
    clearSaid()
    const mine = begin(question, was.from)
    if (was.from >= 0 && chunks[0]?.at <= was.from && seg.end - was.from <= RATE * 30) {
      saying++
      try {
        const whole = heardWords(withoutSlips((await voice().transcribe({ pcm: stretch({ start: was.from, end: seg.end }).buffer, language: heardLang || 'auto' }))?.text))
        if (whole) question = whole
      } catch {}
      saying--
      if (!open || speech !== mine) return
      mine.question = question
      parts.heard.textContent = question
    }
    let joined = false
    try { joined = (await add(question)) === true } catch {}
    // Only now: the answer that was coming starts over before it is kept.
    was.settle(false)
    if (joined || speech !== mine) return
    speech = null
    setTap(null)
    parts.heard.textContent = words
    await ask(words, seg.start)
  }

  // Resolves once the answer is no longer held back, or no longer the one.
  async function heldBack (mine) {
    for (;;) {
      if (!mine.held || speech !== mine) return
      await new Promise((resolve) => { mine.wake = resolve })
    }
  }

  // The answer as it comes, drawn from its markdown as typed chat draws it,
  // so its links open (markdown.js), and once it is done its [n] open its
  // sources (web.js). The newest words stay in view.
  function showSaid (text, live = false, sources = null) {
    const drawn = renderMarkdown(live ? liveMarkdown(text) : text, document)
    if (Array.isArray(sources)) linkCitations(drawn, sources, document)
    parts.said.replaceChildren(drawn)
    parts.said.scrollTop = parts.said.scrollHeight
  }

  // The answer's words and its picture go: a new question.
  function clearSaid () {
    parts.said.textContent = ''
    showPicture(null)
  }

  // The picture an answer made, small under its words, until the next question.
  function showPicture (picture) {
    const img = parts.picture
    if (!img) return
    if (typeof picture?.src !== 'string' || !picture.src) {
      img.hidden = true
      img.removeAttribute('src')
      return
    }
    img.alt = typeof picture.alt === 'string' && picture.alt ? picture.alt.slice(0, 300) : 'Picture'
    const width = Number(picture.width) > 0 ? Number(picture.width) : 0
    const height = Number(picture.height) > 0 ? Number(picture.height) : 0
    if (width && height) {
      img.width = width
      img.height = height
    }
    img.src = picture.src
    img.hidden = false
  }

  // Voice mode's own words for the answer (VOICE_LINES): shown in place of
  // its words, with the picture when one came, and said in their language.
  function own (mine, key, picture = null) {
    const spoken = voiceLine(key, heardLang)
    showSaid(spoken.text)
    showPicture(picture)
    line(mine, spoken)
  }

  function showSlow (text) {
    if (!parts.slow) return
    parts.slow.textContent = typeof text === 'string' ? text.slice(0, 200) : ''
    parts.slow.hidden = !parts.slow.textContent
  }

  // The answer held back while the person talked goes on.
  function release (mine) {
    if (!mine) return
    mine.held = false
    const wake = mine.wake
    mine.wake = null
    wake?.()
  }

  function line (mine, sentence) {
    mine.queue.push(sentence)
    pump(mine)
  }

  // The sentences in line, made into speech one after another. Each plays
  // as soon as it is made; the next is made while it plays.
  async function pump (mine) {
    if (mine.busy) return
    mine.busy = true
    try {
      for (;;) {
        if (speech !== mine || !mine.queue.length) break
        const next = mine.queue.shift()
        // Voice mode's own words come with their language.
        const sentence = typeof next === 'string' ? next : next.text
        const v = voice()
        const lang = typeof next === 'string' ? speechLang(sentence, heardLang) : next.lang
        let id = null
        try {
          ({ id } = await v.speak({ text: sentence, lang }))
        } catch {
          if (lang !== 'en') { try { ({ id } = await v.speak({ text: sentence, lang: 'en' })) } catch {} }
        }
        if (!id) continue
        mine.playing = id
        for (;;) {
          if (speech !== mine) { Promise.resolve(v.speakStop(id)).catch(() => {}); return }
          let step
          try { step = await v.speakNext(id) } catch { break }
          if (step.done || speech !== mine) break
          await heldBack(mine)
          if (speech !== mine) { Promise.resolve(v.speakStop(id)).catch(() => {}); return }
          mine.spoken = true
          mine.settle(true)
          player.enqueue(step.value.pcm, step.value.sampleRate)
          if (state !== 'speaking') setState('speaking')
        }
        mine.playing = null
      }
    } finally {
      mine.busy = false
      if (speech === mine) idle()
    }
  }

  // Nothing left to say for now: the answer is over, or a picture is still
  // being made and it thinks again, saying how far it is.
  function idle () {
    const mine = speech
    if (!mine || mine.queue.length || mine.busy || player?.playing) return
    if (mine.ended) {
      finishSpeaking()
    } else if (mine.making && state === 'speaking') {
      setState('thinking')
      if (mine.step) parts.state.textContent = mine.step
    }
  }

  function finishSpeaking () {
    speech?.settle(false)
    speech = null
    if (open) setState(muted ? 'muted' : 'listening')
  }

  // Stops the answer and its speech at once. listen: go back to listening.
  function interrupt ({ listen = true } = {}) {
    const was = speech
    speech = null
    setTap(null)
    release(was)
    was?.settle(false)
    showSlow('')
    if (was?.playing) Promise.resolve(voice()?.speakStop(was.playing)).catch(() => {})
    player?.stop()
    if (was && !was.ended) stopAnswer()
    talking = 0
    if (listen && open) setState(muted ? 'muted' : 'listening')
  }

  function setMuted (on) {
    muted = on
    parts.mute.setAttribute('aria-pressed', String(on))
    parts.mute.title = on ? 'Unmute' : 'Mute'
    parts.mute.querySelector('.vm-btn-text').textContent = on ? 'Unmute' : 'Mute'
    if (on) { batch = []; batchLength = 0; level = 0; endLive(true) }
    if (state === 'listening' || state === 'hearing' || state === 'muted') setState(on ? 'muted' : 'listening')
  }

  function close () {
    if (!open) return
    open = false
    interrupt({ listen: false })
    mic?.stop()
    mic = null
    player?.close()
    player = null
    if (session) Promise.resolve(voice()?.listenStop(session)).catch(() => {})
    session = null
    chunks = []
    batch = []
    batchLength = 0
    fed = 0
    live = null
    heardTo = 0
    saying = 0
    cut = false
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    document.removeEventListener('keydown', onKey, true)
    view?.remove()
    view = null
  }

  return {
    get isOpen () { return open },
    get state () { return state },
    async show () {
      if (open) return
      open = true
      muted = false
      build()
      setState('starting')
      onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close() } }
      document.addEventListener('keydown', onKey, true)
      frame = requestAnimationFrame(animate)
      parts.end.focus()
      await start()
    },
    close
  }
}
