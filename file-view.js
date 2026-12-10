// The bigger view of a file attached in AI Chat, over the chat: a picture
// fit to the window, or a file's name, kind and size with the text the
// model reads of it. A picture AI Chat made opens in it too, with Save, as
// pictures do in PeerChat. What it shows is a picture this page drew itself
// (files.js, media.js) or text set as text: a file never opens as a page
// here and nothing in it runs. Esc, a click outside it and Close shut it,
// and the focus goes back to what opened it.

import { MAX_VIEW_TEXT, sizeText, typeText } from './attachments.js'

let view = null
let opener = null

function el (tag, className, text = '') {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

function build () {
  view = el('dialog', 'file-view')
  view.setAttribute('closedby', 'any')
  view.addEventListener('keydown', (e) => {
    // Esc shuts the view, not the chats beside it as well.
    if (e.key === 'Escape') e.stopPropagation()
    if (e.key !== 'Tab') return
    // The focus stays in the view: Close, and what it shows to scroll.
    const stops = [...view.querySelectorAll('button, a[href], [tabindex="0"]')]
    const at = stops.indexOf(document.activeElement)
    e.preventDefault()
    stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus()
  })
  view.addEventListener('close', () => {
    view.replaceChildren()
    if (opener?.isConnected) opener.focus()
    opener = null
  })
  document.body.appendChild(view)
}

/**
 * Opens the view of one file.
 * @param {{ name: string, kind: string, size?: number, thumb?: string, items?: Array<object>, meta?: string, save?: { url: string, name: string } }} file
 *   items: what was read of it (files.js readFile), while this tab has them.
 *   meta: the line under its name, in place of its kind and size. save: a
 *   picture this page holds (a blob: address) and the name it saves as.
 * @param {HTMLElement} [from] The preview it was opened from.
 */
export function openFileView (file, from = null) {
  if (!view) build()
  opener = from
  const items = Array.isArray(file.items) ? file.items : []
  const picture = file.kind === 'image' ? items.find((i) => i.kind === 'image')?.dataUrl || file.thumb || '' : ''
  const text = picture ? '' : items.filter((i) => i.kind === 'text').map((i) => i.text).join('\n\n')
  // A scanned PDF is read as pictures of its pages.
  const pages = picture || text ? [] : items.filter((i) => i.kind === 'image' && i.page)

  const bar = el('div', 'file-view-bar')
  const title = el('div', 'file-view-title')
  title.append(el('span', 'file-view-name', file.name), el('span', 'file-view-meta', typeof file.meta === 'string' ? file.meta : [typeText(file.name, file.kind), sizeText(file.size)].filter(Boolean).join(' · ')))
  const close = el('button', 'icon-btn file-view-close')
  close.type = 'button'
  close.setAttribute('aria-label', 'Close')
  close.title = 'Close (Esc)'
  const x = el('span', 'icon')
  x.style.setProperty('--icon', 'url(./assets/svg/x.svg)')
  close.appendChild(x)
  close.addEventListener('click', () => view.close())
  bar.append(title)
  if (/^blob:/.test(file.save?.url || '')) {
    const save = el('a', 'icon-btn file-view-save')
    save.href = file.save.url
    save.download = file.save.name || 'picture.png'
    save.setAttribute('aria-label', 'Save')
    save.title = 'Save'
    const down = el('span', 'icon')
    down.style.setProperty('--icon', 'url(./assets/svg/download.svg)')
    save.appendChild(down)
    bar.appendChild(save)
  }
  bar.appendChild(close)
  view.replaceChildren(bar)

  if (picture) {
    const img = el('img', 'file-view-picture')
    img.src = picture
    img.alt = file.name
    view.appendChild(img)
  } else if (text) {
    const pre = el('pre', 'file-view-text', text.slice(0, MAX_VIEW_TEXT))
    pre.tabIndex = 0
    view.appendChild(pre)
  } else if (pages.length) {
    const box = el('div', 'file-view-pages')
    box.tabIndex = 0
    for (const page of pages) {
      const img = el('img')
      img.src = page.dataUrl
      img.alt = page.name
      box.appendChild(img)
    }
    view.appendChild(box)
  }
  const note = picture
    ? (items.length ? '' : 'Only a small copy is kept with the chat.')
    : text || pages.length
      ? (text.length > MAX_VIEW_TEXT ? 'Showing the start of the file.' : '')
      : (file.size ? 'Only its name and size are kept with the chat.' : 'Only its name is kept with the chat.')
  if (note) view.appendChild(el('p', 'file-view-note', note))
  view.setAttribute('aria-label', file.name)
  view.showModal()
  close.focus()
}
