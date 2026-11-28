// The model menu: a small pill at the bottom left of a message box that
// opens a list of models, Automatic first, then each model with where it is.
// The choice is kept per app in localStorage (peersky:model:<app>) and goes
// with each request as `model`. It lists what window._llmBridge.models()
// gives, which PeerSky gives only its own pages. Self-contained with
// model-menu.css, so any of PeerSky's apps can use it.

const AUTO = { id: '', name: 'Automatic', where: 'Picks a model for each question', vision: false, local: false }

const CHEVRON = '<svg class="model-menu__chevron" aria-hidden="true" focusable="false" viewBox="0 0 16 16" fill="currentColor"><path fill-rule="evenodd" d="M1.646 4.646a.5.5 0 0 1 .708 0L8 10.293l5.646-5.647a.5.5 0 0 1 .708.708l-6 6a.5.5 0 0 1-.708 0l-6-6a.5.5 0 0 1 0-.708"/></svg>'
const CHECK = '<svg aria-hidden="true" focusable="false" viewBox="0 0 16 16" fill="currentColor"><path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0"/></svg>'
const PICTURE = '<svg aria-hidden="true" focusable="false" viewBox="0 0 16 16" fill="currentColor"><path d="M6.002 5.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0"/><path d="M2.002 1a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V3a2 2 0 0 0-2-2zm12 1a1 1 0 0 1 1 1v6.5l-3.777-1.947a.5.5 0 0 0-.577.093l-3.71 3.71-2.66-1.772a.5.5 0 0 0-.63.062L1.002 12V3a1 1 0 0 1 1-1z"/></svg>'

export function storageKey (appId) {
  return `peersky:model:${appId}`
}

/**
 * What the menu lists, from window._llmBridge.models().
 * @param {{ builtin?: boolean, selected?: string, models?: Array<object> }} info
 * @returns {{ fixed: string|null, entries: Array<{ id: string, name: string, where: string, vision: boolean, local: boolean, bytes: number }> }}
 *   fixed: the model's name when another server than PeerSky's own engine
 *   answers; it has no menu then.
 */
export function menuEntries (info) {
  const models = Array.isArray(info?.models) ? info.models : []
  if (info && info.builtin === false) {
    const name = String(info.selected || models[0]?.name || '').trim().slice(0, 200)
    return { fixed: name || 'Model in Settings', entries: [] }
  }
  const seen = new Set([''])
  const entries = [AUTO]
  for (const m of models) {
    if (!m || typeof m.id !== 'string' || !m.id || seen.has(m.id)) continue
    seen.add(m.id)
    entries.push({
      id: m.id.slice(0, 200),
      name: String(m.name || 'Model').trim().slice(0, 200) || 'Model',
      where: String(m.where || '').trim().slice(0, 120),
      vision: m.vision === true,
      local: m.local === true,
      // Its file's size, 0 when not known.
      bytes: Number.isFinite(m.bytes) && m.bytes > 0 ? Math.round(m.bytes) : 0
    })
  }
  return { fixed: null, entries }
}

/**
 * The model to use: the one this app saved, else the one chosen in
 * Settings, else Automatic. A saved one that no device has now gives way to
 * Automatic, and `gone` names it.
 * @param {{ id: string, name?: string }|null} saved
 * @param {{ entries: Array<object> }} list From menuEntries.
 * @param {string} [settingsModel] The Settings choice, '' for Automatic.
 */
export function chooseModel (saved, list, settingsModel = '') {
  const has = (id) => list.entries.some((e) => e.id === id)
  if (saved && typeof saved.id === 'string') {
    if (saved.id === '' || has(saved.id)) return { id: saved.id, gone: null }
    return { id: '', gone: { id: saved.id, name: String(saved.name || 'The model you picked').slice(0, 200) } }
  }
  return { id: settingsModel && has(settingsModel) ? settingsModel : '', gone: null }
}

export function readSaved (appId, storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(storageKey(appId))
    if (raw === null || raw === undefined) return null
    const value = JSON.parse(raw)
    if (typeof value === 'string') return { id: value, name: '' }
    if (value && typeof value.id === 'string') return { id: value.id.slice(0, 200), name: typeof value.name === 'string' ? value.name.slice(0, 200) : '' }
  } catch {}
  return null
}

export function saveChoice (appId, entry, storage = globalThis.localStorage) {
  try { storage?.setItem(storageKey(appId), JSON.stringify({ id: entry.id, name: entry.name })) } catch {}
}

let menus = 0

/**
 * Builds the menu into `mount`.
 * @param {object} o
 * @param {string} o.appId Which app, for the saved choice.
 * @param {HTMLElement} o.mount
 * @param {object} [o.bridge] window._llmBridge.
 * @param {(entry: object) => void} [o.onChange] When the model in use changes.
 * @param {(text: string) => void} [o.onNotice] Something to tell the person.
 * @param {() => void} [o.onList] Each time the list of models comes in.
 */
export function createModelMenu ({ appId, mount, bridge = globalThis._llmBridge, onChange = () => {}, onNotice = () => {}, onList = () => {} }) {
  const doc = mount.ownerDocument
  const n = ++menus
  const root = doc.createElement('div')
  root.className = 'model-menu'
  root.hidden = true
  const pill = doc.createElement('button')
  pill.type = 'button'
  pill.className = 'model-menu__pill'
  pill.setAttribute('aria-haspopup', 'listbox')
  pill.setAttribute('aria-expanded', 'false')
  pill.setAttribute('aria-controls', `model-menu-list-${n}`)
  const label = doc.createElement('span')
  label.className = 'model-menu__label'
  pill.append(label)
  pill.insertAdjacentHTML('beforeend', CHEVRON)
  const fixed = doc.createElement('span')
  fixed.className = 'model-menu__pill is-fixed'
  fixed.title = 'Set in Settings > AI / LLMs'
  fixed.hidden = true
  const list = doc.createElement('div')
  list.className = 'model-menu__list'
  list.id = `model-menu-list-${n}`
  list.setAttribute('role', 'listbox')
  list.setAttribute('aria-label', 'Models')
  list.tabIndex = -1
  list.hidden = true
  root.append(pill, fixed, list)
  mount.append(root)

  let state = { fixed: null, entries: [AUTO] }
  let settingsModel = ''
  let current = AUTO
  let gone = null
  let active = 0
  let told = ''
  let asked = 0
  let recheck = 0

  const entryById = (id) => state.entries.find((e) => e.id === id) || AUTO

  function show () {
    root.hidden = false
    const isFixed = state.fixed !== null
    pill.hidden = isFixed
    fixed.hidden = !isFixed
    if (isFixed) {
      fixed.textContent = state.fixed
      return
    }
    label.textContent = current.name
    const where = current.id && current.where ? `, ${current.where}` : ''
    pill.setAttribute('aria-label', `Model: ${current.name}${where}. Choose another`)
    pill.title = current.id ? `${current.name}${current.where ? ' · ' + current.where : ''}` : 'Automatic picks a model for each question'
    if (!list.hidden) drawList()
  }

  function drawList () {
    list.replaceChildren()
    state.entries.forEach((e, i) => {
      const option = doc.createElement('div')
      option.className = 'model-menu__option' + (i === active ? ' is-active' : '')
      option.id = `model-menu-${n}-${i}`
      option.setAttribute('role', 'option')
      option.setAttribute('aria-selected', String(e.id === current.id))
      const check = doc.createElement('span')
      check.className = 'model-menu__check'
      check.innerHTML = CHECK
      const text = doc.createElement('span')
      text.className = 'model-menu__text'
      const name = doc.createElement('span')
      name.className = 'model-menu__name'
      name.textContent = e.name
      text.append(name)
      if (e.where) {
        const where = doc.createElement('span')
        where.className = 'model-menu__where'
        where.textContent = e.where
        text.append(where)
      }
      option.append(check, text)
      if (e.vision) {
        const tag = doc.createElement('span')
        tag.className = 'model-menu__tag'
        tag.title = 'Reads pictures'
        tag.innerHTML = PICTURE
        const words = doc.createElement('span')
        words.className = 'model-menu__sr'
        words.textContent = ', reads pictures'
        tag.append(words)
        option.append(tag)
      }
      option.addEventListener('mousemove', () => setActive(i, false))
      option.addEventListener('mousedown', (ev) => ev.preventDefault())
      option.addEventListener('click', () => pick(i))
      list.append(option)
    })
    if (state.entries.length === 1) {
      const more = doc.createElement('a')
      more.className = 'model-menu__more'
      more.href = 'peersky://settings/llm'
      more.textContent = 'Get a model in Settings > AI / LLMs'
      list.append(more)
    }
    list.setAttribute('aria-activedescendant', `model-menu-${n}-${active}`)
  }

  function setActive (i, scroll = true) {
    active = Math.max(0, Math.min(state.entries.length - 1, i))
    for (const [k, el] of [...list.querySelectorAll('.model-menu__option')].entries()) el.classList.toggle('is-active', k === active)
    list.setAttribute('aria-activedescendant', `model-menu-${n}-${active}`)
    if (scroll) list.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' })
  }

  function open () {
    if (state.fixed !== null || !list.hidden) return
    active = Math.max(0, state.entries.findIndex((e) => e.id === current.id))
    list.hidden = false
    pill.setAttribute('aria-expanded', 'true')
    drawList()
    list.focus({ preventScroll: true })
    setActive(active)
    refresh()
  }

  function close (focusPill = true) {
    if (list.hidden) return
    list.hidden = true
    pill.setAttribute('aria-expanded', 'false')
    if (focusPill) pill.focus({ preventScroll: true })
  }

  function use (entry, { save = false } = {}) {
    const changed = entry.id !== current.id
    current = entry
    if (save) {
      saveChoice(appId, entry)
      gone = null
      told = ''
    }
    show()
    if (changed) onChange(entry)
  }

  function pick (i) {
    const entry = state.entries[i]
    if (entry) use(entry, { save: true })
    close()
  }

  pill.addEventListener('click', () => (list.hidden ? open() : close()))
  pill.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault()
      open()
    }
  })
  list.addEventListener('keydown', (ev) => {
    const keys = {
      ArrowDown: () => setActive(active + 1),
      ArrowUp: () => setActive(active - 1),
      Home: () => setActive(0),
      End: () => setActive(state.entries.length - 1),
      PageDown: () => setActive(active + 5),
      PageUp: () => setActive(active - 5),
      Enter: () => pick(active),
      ' ': () => pick(active),
      Escape: () => close()
    }
    if (ev.key === 'Tab') {
      close(false)
      return
    }
    const run = keys[ev.key]
    if (!run) return
    ev.preventDefault()
    ev.stopPropagation()
    run()
  })
  list.addEventListener('focusout', (ev) => {
    if (!root.contains(ev.relatedTarget)) close(false)
  })
  doc.addEventListener('mousedown', (ev) => {
    if (!root.contains(ev.target)) close(false)
  })

  // Asks PeerSky again which models there are. A model picked here that no
  // device has now gives way to Automatic, and comes back with its device.
  async function refresh () {
    if (!bridge?.models) {
      root.hidden = true
      return
    }
    const mine = ++asked
    let info
    try { info = await bridge.models() } catch { info = null }
    if (mine !== asked) return
    if (!info || typeof info !== 'object') return
    state = menuEntries(info)
    settingsModel = typeof info.selected === 'string' ? info.selected : ''
    const saved = readSaved(appId)
    const choice = chooseModel(saved, state, settingsModel)
    gone = choice.gone
    use(entryById(choice.id))
    onList()
    if (!list.hidden) {
      active = Math.min(active, state.entries.length - 1)
      drawList()
    }
    if (gone) {
      // A device that just started may not have heard of the others yet:
      // look once more before saying the model is gone.
      if (!recheck) {
        recheck = setTimeout(() => { recheck = -1; refresh() }, 4000)
        return
      }
      const text = `${gone.name} is not on any of your devices now, so Automatic answers.`
      if (told !== gone.id) {
        told = gone.id
        onNotice(text)
      }
    } else {
      told = ''
    }
  }

  globalThis.addEventListener?.('focus', () => refresh())
  refresh()

  return {
    element: root,
    // The model to send: '' for Automatic.
    get value () { return state.fixed !== null ? '' : current.id },
    get entry () { return current },
    get builtin () { return state.fixed === null },
    get entries () { return state.entries.slice() },
    refresh,
    close
  }
}
