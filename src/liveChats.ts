import type { Preview } from './direct.ts'

// Chrome copies each function into the WhatsApp tab without its module scope.
// Keep each self-contained and limit lookups to the visible chat list.
export function readLiveChats(): Array<{
  name: string
  avatar?: string
  preview: string
  time: string
  unread: boolean
}> {
  if (location.origin !== 'https://web.whatsapp.com' || location.pathname !== '/') return []
  const pane = document.querySelector<HTMLElement>('#pane-side')
  if (!pane) return []
  const bounds = pane.getBoundingClientRect()
  function visible(node: Element) {
    if (node.closest('[hidden], [aria-hidden="true"], [inert]')) return false
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
    const box = node.getBoundingClientRect()
    return (
      Math.max(box.left, bounds.left, 0) < Math.min(box.right, bounds.right, window.innerWidth) &&
      Math.max(box.top, bounds.top, 0) < Math.min(box.bottom, bounds.bottom, window.innerHeight)
    )
  }
  const unreadLabel =
    /^(?:\d+\+?\s+)?(?:unread(?: messages?)?|(?:mensajes? )?(?:sin leer|no le[ií]dos?))$/i
  const chats = []
  for (const row of pane.querySelectorAll<HTMLElement>('[role="row"]')) {
    const name = row.querySelector<HTMLElement>('span[dir="auto"][title]')
    if (!name || !visible(name) || !name.title.trim()) continue
    const preview = row.querySelectorAll<HTMLElement>('span[title]')[1]
    const stamp = name.closest('[role="gridcell"]')?.lastElementChild
    const time =
      stamp instanceof HTMLElement &&
      !stamp.contains(name) &&
      !stamp.contains(preview ?? null) &&
      visible(stamp)
        ? stamp.innerText.trim()
        : ''
    const unread = [...row.querySelectorAll('[aria-label]')].some(
      (badge) => visible(badge) && unreadLabel.test(badge.getAttribute('aria-label')!.trim()),
    )
    // A tooltip can contain more than one line. Keep only a short first line,
    // without splitting a surrogate pair at the cutoff.
    const snippet = preview && preview !== name && visible(preview) ? preview.title : ''
    const firstLine = snippet.slice(0, 240).split(/[\r\n\u2028\u2029]/, 1)[0]
    const avatar = row.querySelector('img')?.src
    chats.push({
      ...(avatar && /^https:\/\/[\w.-]+\.cdn\.whatsapp\.net\//.test(avatar) ? { avatar } : {}),
      name: name.title,
      preview: firstLine.replace(/[\uD800-\uDBFF]$/, '').trim(),
      time,
      unread,
    })
  }
  return chats
}

// Explicit indexing or locating only. Scrolling the virtual list does not
// select any conversation. The caller must still verify and open a match.
export async function scanChatList(wanted?: string): Promise<Preview[]> {
  const correctPage = () =>
    location.origin === 'https://web.whatsapp.com' && location.pathname === '/'
  if (
    !correctPage() ||
    (wanted !== undefined && (typeof wanted !== 'string' || !wanted.trim() || wanted.length > 512))
  )
    return []
  const pane = document.querySelector<HTMLElement>('#pane-side')
  if (!pane) return []
  const start = pane.scrollTop
  const deadline = Date.now() + 6000
  const bounds = pane.getBoundingClientRect()
  const height = Math.min(bounds.bottom, window.innerHeight) - Math.max(bounds.top, 0)
  if (height <= 0 || bounds.right <= 0 || bounds.left >= window.innerWidth) return []
  const view = pane.clientHeight || bounds.height
  const step = Math.max(1, Math.floor(Math.min(view, height) * 0.8))
  let interrupted = false
  const stop = () => {
    interrupted = true
  }
  const current = () =>
    !interrupted &&
    correctPage() &&
    document.querySelector('#pane-side') === pane &&
    !pane.closest('[hidden],[inert],[aria-hidden=true]') &&
    pane.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    Math.abs(pane.getBoundingClientRect().top - bounds.top) < 2 &&
    Math.abs((pane.clientHeight || pane.getBoundingClientRect().height) - view) < 2
  if (!current()) return []

  function visible(node: Element) {
    if (
      node.closest('[hidden],[inert],[aria-hidden=true]') ||
      !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false
    const box = node.getBoundingClientRect()
    return (
      Math.max(box.left, bounds.left, 0) < Math.min(box.right, bounds.right, window.innerWidth) &&
      Math.max(box.top, bounds.top, 0) < Math.min(box.bottom, bounds.bottom, window.innerHeight)
    )
  }

  const unreadLabel =
    /^(?:\d+\+?\s+)?(?:unread(?: messages?)?|(?:mensajes? )?(?:sin leer|no le[ií]dos?))$/i
  const read = () => {
    const rows: { chat: Preview; top: number }[] = []
    for (const row of pane.querySelectorAll<HTMLElement>('[role=row]')) {
      const name = row.querySelector<HTMLElement>('span[dir=auto][title]')
      if (!name || !visible(name) || !name.title.trim() || name.title.length > 512) continue
      const preview = row.querySelectorAll<HTMLElement>('span[title]')[1]
      const snippet = preview && preview !== name && visible(preview) ? preview.title : ''
      const firstLine = snippet.slice(0, 240).split(/[\r\n\u2028\u2029]/, 1)[0]
      const stamp = name.closest('[role=gridcell]')?.lastElementChild
      const time =
        stamp instanceof HTMLElement &&
        !stamp.contains(name) &&
        !stamp.contains(preview ?? null) &&
        visible(stamp)
          ? stamp.innerText.trim()
          : ''
      const unread = [...row.querySelectorAll('[aria-label]')].some(
        (badge) => visible(badge) && unreadLabel.test(badge.getAttribute('aria-label')!.trim()),
      )
      const avatar = row.querySelector('img')?.src
      rows.push({
        top: row.getBoundingClientRect().top - bounds.top + pane.scrollTop,
        chat: {
          name: name.title,
          preview: firstLine.replace(/[\uD800-\uDBFF]$/, '').trim(),
          time,
          unread,
          ...(avatar && /^https:\/\/[\w.-]+\.cdn\.whatsapp\.net\//.test(avatar) ? { avatar } : {}),
        },
      })
    }
    return rows.sort((a, b) => a.top - b.top)
  }

  // Hidden Chrome tabs can throttle animation frames. Wake on recycled rows,
  // with a short timer fallback for rows already rendered outside the viewport.
  const move = async (offset: number) => {
    if (Math.abs(pane.scrollTop - offset) < 1) return true
    await new Promise<void>((resolve) => {
      const done = () => {
        observer.disconnect()
        window.clearTimeout(timer)
        resolve()
      }
      const observer = new window.MutationObserver(done)
      observer.observe(pane, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['title'],
      })
      const timer = window.setTimeout(done, 65)
      pane.scrollTop = offset
    })
    return current() && Math.abs(pane.scrollTop - offset) < 2
  }

  const found = new Map<string, { chat: Preview; top: number }>()
  const ambiguous = new Set<string>()
  let positioned = false
  const events = ['wheel', 'touchstart', 'pointerdown', 'keydown']
  for (const event of events) pane.addEventListener(event, stop, true)
  try {
    let offset = 0
    // Reserve a final turn to bring a located row back into view even if
    // Chrome batches background timers.
    const scanUntil = deadline - (wanted ? 1300 : 500)
    let previousPage = new Map<number, string>()
    for (let page = 0; page < 100 && Date.now() < scanUntil; page++) {
      if (!(await move(offset)) || !current()) return []
      const rows = read()
      if (!rows.length) break
      const seen = new Set<string>()
      for (const item of rows) {
        const { name } = item.chat
        const priorName = previousPage.get(Math.round(item.top))
        if (priorName && priorName !== name) return [] // list reordered during the scan
        const previous = found.get(name)
        // The same physical row can appear in two successive views. A title
        // found at two list positions is unsafe as a conversation identifier.
        if (seen.has(name) || (previous && Math.abs(previous.top - item.top) > 2))
          ambiguous.add(name)
        else if (!previous && found.size < 400) found.set(name, item)
        else if (previous && !previous.chat.preview && item.chat.preview) found.set(name, item)
        seen.add(name)
      }
      previousPage = new Map(rows.map(({ top, chat }) => [Math.round(top), chat.name]))
      const next = Math.min(offset + step, pane.scrollHeight - view)
      if (found.size >= 400 || next - offset < 1) break
      offset = next
    }
    if (!current()) return []
    const match = wanted && found.get(wanted)
    if (match && !ambiguous.has(wanted) && Date.now() < deadline) {
      const target = Math.max(
        0,
        Math.min(pane.scrollHeight - view, Math.round(match.top - height / 3)),
      )
      if (!(await move(target)) || !current()) return []
      const candidates = read().filter(({ chat }) => chat.name === wanted)
      positioned = candidates.length === 1 && Math.abs(candidates[0].top - match.top) < 2
    }
    return [...found.values()]
      .filter(({ chat }) => !ambiguous.has(chat.name) && (chat.name !== wanted || positioned))
      .map(({ chat }) => chat)
  } finally {
    for (const event of events) pane.removeEventListener(event, stop, true)
    if (
      !positioned &&
      !interrupted &&
      correctPage() &&
      document.querySelector('#pane-side') === pane &&
      pane.scrollTop !== start
    )
      pane.scrollTop = start
  }
}

// Only invoked for a direct click in Ito. Recheck the live list before opening
// a chat, since WhatsApp can recycle a row or reorder the list at any time.
export function showChat(name: string): boolean {
  if (location.origin !== 'https://web.whatsapp.com' || location.pathname !== '/' || !name.trim())
    return false
  const pane = document.querySelector<HTMLElement>('#pane-side')
  if (!pane) return false
  const bounds = pane.getBoundingClientRect()
  let target: HTMLElement | undefined
  for (const row of pane.querySelectorAll<HTMLElement>('[role="row"]')) {
    const label = row.querySelector<HTMLElement>('span[dir="auto"][title]')
    if (!label || label.closest('[hidden], [aria-hidden="true"], [inert]')) continue
    if (!label.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const box = label.getBoundingClientRect()
    if (
      Math.max(box.left, bounds.left, 0) >= Math.min(box.right, bounds.right, window.innerWidth) ||
      Math.max(box.top, bounds.top, 0) >= Math.min(box.bottom, bounds.bottom, window.innerHeight)
    )
      continue
    if (label.title !== name) continue
    if (target) return false
    const action = label.closest<HTMLElement>('[role=gridcell] > div[tabindex]')
    if (!action || !action.contains(label)) return false
    target = label
  }
  if (!target) return false
  if (target.closest('[aria-selected=true]')) return true
  // Dispatch at the visible title inside the interactive cell. Events on
  // its outer keyboard wrapper never reach the service's inner controls.
  const boundsOfTitle = target.getBoundingClientRect()
  const coords = {
    clientX: boundsOfTitle.left + boundsOfTitle.width / 2,
    clientY: boundsOfTitle.top + boundsOfTitle.height / 2,
    bubbles: true,
    cancelable: true,
    button: 0,
  }
  const pointer = { ...coords, pointerId: 1, pointerType: 'mouse', isPrimary: true }
  if (window.PointerEvent)
    target.dispatchEvent(new window.PointerEvent('pointerdown', { ...pointer, buttons: 1 }))
  target.dispatchEvent(new window.MouseEvent('mousedown', { ...coords, buttons: 1 }))
  if (window.PointerEvent) target.dispatchEvent(new window.PointerEvent('pointerup', pointer))
  target.dispatchEvent(new window.MouseEvent('mouseup', coords))
  target.click()
  return true
}
