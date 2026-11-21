// Voice in AI Chat, on the page's side: the microphone as 16 kHz 16-bit
// PCM for PeerSky's speech to text, how loud it is for the animations,
// answers cut into sentences as they stream so the first one is spoken
// soon, and speech played back in order. The models run in PeerSky
// (src/llm/voice), on this computer. The pure parts take no browser, so
// tests run them as they are (test/llm/ai-chat-voice.test.js).

export const RATE = 16000

/** Float samples at `from` Hz as float samples at `to` Hz, averaged. */
export function downsample (input, from, to = RATE) {
  if (!input?.length) return new Float32Array(0)
  if (from === to) return Float32Array.from(input)
  const ratio = from / to
  const out = new Float32Array(Math.floor(input.length / ratio))
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio)
    const end = Math.min(input.length, Math.floor((i + 1) * ratio))
    let sum = 0
    for (let j = start; j < end; j++) sum += input[j]
    out[i] = end > start ? sum / (end - start) : input[start] || 0
  }
  return out
}

/** Float samples in -1..1 as 16-bit PCM. */
export function toInt16 (input) {
  const out = new Int16Array(input.length)
  for (let i = 0; i < input.length; i++) {
    const v = Math.max(-1, Math.min(1, input[i]))
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff
  }
  return out
}

/** 16-bit PCM as float samples. */
export function toFloat32 (input) {
  const out = new Float32Array(input.length)
  for (let i = 0; i < input.length; i++) out[i] = input[i] / 0x8000
  return out
}

/** How loud a stretch of samples is, 0 to 1, as a person hears it. */
export function levelOf (samples) {
  if (!samples?.length) return 0
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i]
  const rms = Math.sqrt(sum / samples.length)
  // -50 dB is silence, -10 dB is loud.
  const db = 20 * Math.log10(rms || 1e-9)
  return Math.max(0, Math.min(1, (db + 50) / 40))
}

// Where a sentence ends: after . ! ? and their wide forms, at a line end.
const END = /([.!?。！？](?:["'”’)\]]*)(?=\s)|[。！？]|\n+)/g
// The first sentence goes out at a comma once it is this long, so the
// first sound comes soon.
const FIRST_AT = 80
const MAX_SENTENCE = 300

/**
 * Text that streams in, given back a sentence at a time as each one ends.
 * push(text) returns the sentences that ended; flush() what is left.
 * Code blocks are skipped: they are read badly and mean nothing aloud.
 */
export class SentenceFeed {
  constructor () {
    this.buffer = ''
    this.sent = 0
    this.inCode = false
  }

  push (text) {
    this.buffer += String(text ?? '')
    return this.take(false)
  }

  flush () {
    return this.take(true)
  }

  take (all) {
    const out = []
    for (;;) {
      // Code blocks are left out whole.
      const fence = this.buffer.indexOf('```')
      if (this.inCode) {
        if (fence === -1) { if (all) this.buffer = ''; break }
        this.buffer = this.buffer.slice(fence + 3).replace(/^[^\n]*\n?/, '')
        this.inCode = false
        continue
      }
      const before = fence === -1 ? this.buffer : this.buffer.slice(0, fence)
      END.lastIndex = 0
      const m = END.exec(before)
      let cut = m ? m.index + m[0].length : -1
      if (cut === -1 && this.sent === 0 && before.length >= FIRST_AT) {
        const comma = before.lastIndexOf(', ', before.length - 1)
        if (comma >= 20) cut = comma + 1
      }
      if (cut === -1 && before.length >= MAX_SENTENCE) {
        const space = before.lastIndexOf(' ', MAX_SENTENCE)
        cut = space > 40 ? space : MAX_SENTENCE
      }
      if (cut === -1 && fence !== -1) cut = fence
      if (cut === -1) {
        if (all && before.trim()) { out.push(before.trim()); this.buffer = '' }
        break
      }
      const sentence = before.slice(0, cut).trim()
      this.buffer = this.buffer.slice(cut)
      if (fence !== -1 && cut === fence) {
        this.buffer = this.buffer.slice(3)
        this.inCode = true
      }
      if (sentence && /[\p{L}\p{N}]/u.test(sentence)) {
        out.push(sentence)
        this.sent++
      }
    }
    return out
  }
}

/**
 * The language to read text in, by its script: the voice speaks a
 * language PeerSky names, and most text in Latin script here is English.
 * `heard`, when given, is the language the person spoke.
 */
export function speechLang (text, heard = '') {
  const s = String(text ?? '').slice(0, 400)
  if (/[ऀ-ॿ]/.test(s)) return 'hi'
  if (/[가-힯]/.test(s)) return 'ko'
  if (/[぀-ヿ]/.test(s)) return 'ja'
  if (/[؀-ۿ]/.test(s)) return 'ar'
  if (/[Ͱ-Ͽ]/.test(s)) return 'el'
  if (/[Ѐ-ӿ]/.test(s)) return /[іїєґ]/i.test(s) ? 'uk' : 'ru'
  return typeof heard === 'string' && /^[a-z]{2}$/.test(heard) ? heard : 'en'
}

// --- In the browser ---

/**
 * The microphone, as 16 kHz 16-bit PCM in chunks of about 100 ms, and how
 * loud it is. getUserMedia asks once through PeerSky's own prompt.
 */
export class Mic {
  constructor ({ onChunk = () => {}, onLevel = () => {} } = {}) {
    this.onChunk = onChunk
    this.onLevel = onLevel
    this.stream = null
    this.context = null
    this.node = null
    this.pending = []
    this.pendingLength = 0
  }

  async start () {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
    })
    const AudioContext = window.AudioContext || window.webkitAudioContext
    this.context = new AudioContext()
    const source = this.context.createMediaStreamSource(this.stream)
    // ScriptProcessor needs no module file; 4096 frames is about 90 ms.
    this.node = this.context.createScriptProcessor(4096, 1, 1)
    this.node.onaudioprocess = (e) => {
      const input = e.inputBuffer.getChannelData(0)
      this.onLevel(levelOf(input))
      const pcm = toInt16(downsample(input, this.context.sampleRate, RATE))
      this.onChunk(pcm)
    }
    source.connect(this.node)
    // A ScriptProcessor runs only while connected to the output; it writes
    // nothing to it.
    this.node.connect(this.context.destination)
  }

  stop () {
    try { this.node?.disconnect() } catch {}
    if (this.node) this.node.onaudioprocess = null
    for (const track of this.stream?.getTracks() || []) track.stop()
    this.context?.close().catch(() => {})
    this.node = null
    this.stream = null
    this.context = null
  }
}

/**
 * Speech played in order as it comes, with how loud it is as it plays.
 * enqueue(pcm, sampleRate) plays after what is queued; stop() stops at once.
 */
export class Player {
  constructor ({ onLevel = () => {}, onIdle = () => {} } = {}) {
    this.onLevel = onLevel
    this.onIdle = onIdle
    this.context = null
    this.analyser = null
    this.sources = new Set()
    this.until = 0
    this.frame = 0
  }

  ensure () {
    if (this.context) return
    const AudioContext = window.AudioContext || window.webkitAudioContext
    this.context = new AudioContext()
    this.analyser = this.context.createAnalyser()
    this.analyser.fftSize = 1024
    this.analyser.connect(this.context.destination)
  }

  get playing () {
    return this.sources.size > 0
  }

  enqueue (pcm, sampleRate) {
    this.ensure()
    const samples = pcm instanceof Float32Array ? pcm : toFloat32(pcm)
    if (!samples.length) return
    const buffer = this.context.createBuffer(1, samples.length, sampleRate)
    buffer.copyToChannel(samples, 0)
    const source = this.context.createBufferSource()
    source.buffer = buffer
    source.connect(this.analyser)
    const at = Math.max(this.context.currentTime + 0.02, this.until)
    source.start(at)
    this.until = at + buffer.duration
    this.sources.add(source)
    source.onended = () => {
      this.sources.delete(source)
      if (!this.sources.size) { this.stopMeter(); this.onIdle() }
    }
    this.meter()
  }

  meter () {
    if (this.frame) return
    const data = new Float32Array(this.analyser.fftSize)
    const tick = () => {
      this.analyser.getFloatTimeDomainData(data)
      this.onLevel(levelOf(data))
      this.frame = this.sources.size ? requestAnimationFrame(tick) : 0
    }
    this.frame = requestAnimationFrame(tick)
  }

  stopMeter () {
    if (this.frame) cancelAnimationFrame(this.frame)
    this.frame = 0
    this.onLevel(0)
  }

  stop () {
    for (const source of this.sources) {
      source.onended = null
      try { source.stop() } catch {}
    }
    this.sources.clear()
    this.until = 0
    this.stopMeter()
  }

  close () {
    this.stop()
    this.context?.close().catch(() => {})
    this.context = null
  }
}
