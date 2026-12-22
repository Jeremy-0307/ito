// Chrome copies each function into the WhatsApp tab without its module scope.
// Keep both functions self-contained, and limit lookups to the visible chat list.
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
