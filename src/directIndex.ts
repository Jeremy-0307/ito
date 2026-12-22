import type { Preview } from './direct.ts'

// Chrome serializes this function alone. Only scroll the inbox list. The
// caller must re-check the visible row with directList before opening it.
export async function scanDirectList(
  site: 'instagram' | 'x',
  wanted?: { name: string; path?: string },
): Promise<Preview[]> {
  const deadline = Date.now() + 5900
  const ig = site === 'instagram'
  const { origin, pathname } = location
  const xPath = /^\/i\/chat\/[\w:-]+\/?$/
  if (
    ig
      ? origin !== 'https://www.instagram.com' ||
        !/^\/direct\/(?:inbox|t\/[\w-]+)\/?$/.test(pathname)
      : site !== 'x' || origin !== 'https://x.com' || !/^\/i\/chat(?:\/[\w:-]+)?\/?$/.test(pathname)
  )
    return []
  if (
    wanted !== undefined &&
    (!wanted ||
      typeof wanted.name !== 'string' ||
      !wanted.name.trim() ||
      wanted.name.length > 512 ||
      (ig
        ? wanted.path !== undefined
        : typeof wanted.path !== 'string' || !xPath.test(wanted.path)))
  )
    return []

  const main = document.querySelector('main')
  if (!main) return []
  const root = ig
    ? main
    : ([main, ...main.querySelectorAll('*')].find((node) =>
        node.shadowRoot?.querySelector('[role=listbox]'),
      )?.shadowRoot ?? main)
  const selector = ig ? '[role=button][tabindex="0"]' : 'a[role=option][href]'
  const navigation = ig && !!root.querySelector('[role=navigation] [role=button][tabindex="0"] img')
  const exclude =
    '[hidden],[inert],[aria-hidden=true],[role=dialog],[role=grid],[role=article],[role=log],[contenteditable=true]'
  const visible = (node: Element) =>
    !node.closest(exclude) && node.checkVisibility?.({ visibilityProperty: true }) !== false

  // Match the exact same title and href that a regular directList read uses.
  function rowFor(button: HTMLElement) {
    const node = ig ? button : button.parentElement
    if (!node || !visible(node) || (navigation && !button.closest('[role=navigation]'))) return
    const box = node.getBoundingClientRect()
    if (
      box.width <= 0 ||
      box.height <= 0 ||
      box.left >= window.innerWidth ||
      box.right <= 0 ||
      box.bottom <= 0 ||
      box.top >= window.innerHeight
    )
      return
    const img = node.querySelector('img')
    const path = button.getAttribute('href') ?? ''
    if (
      ig
        ? !img || box.height < 44 || box.height > 106
        : !button.closest('[role=listbox]') || !xPath.test(path)
    )
      return
    const parts = ig
      ? [...node.querySelectorAll<HTMLElement>('span[dir=auto]')]
          .filter((s) => !s.querySelector('span[dir=auto]'))
          .map((s) => s.innerText.trim())
      : node.innerText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
    const name = parts[0]
    if (!name || name.length > 512 || parts.length < 2) return
    const src = img?.currentSrc || img?.src
    const chat: Preview = {
      name,
      preview: (ig ? parts[1] : parts.slice(2).join(' ')).split('\n')[0].slice(0, 240),
      time: ((ig ? parts[2] : parts[1]) ?? '').slice(0, 30),
      unread:
        /(?:^|\n)(?:Unread|No leído|Sin leer)(?:$|\n)/i.test(node.innerText) ||
        !!node.querySelector(
          '[aria-label="Unread" i],[aria-label="No leído" i],[aria-label="Sin leer" i]',
        ),
      ...(src &&
      /^https:\/\/(?:[\w.-]+\.(?:cdninstagram\.com|fbcdn\.net)|pbs\.twimg\.com)\//.test(src)
        ? { avatar: src }
        : {}),
      ...(!ig ? { path } : {}),
    }
    return { chat, node, box, key: ig ? name : path }
  }

  // A conversation and its list are separate vertical scroll containers.
  // Don't fall back to scrolling the document or an enclosing split view.
  const panes = new Map<HTMLElement, number>()
  for (const button of root.querySelectorAll<HTMLElement>(selector)) {
    const item = rowFor(button)
    if (!item || item.box.top >= window.innerHeight || item.box.bottom <= 0) continue
    for (let el = item.node.parentElement; el && el !== main; el = el.parentElement) {
      if (
        !el.clientHeight ||
        el.scrollHeight <= el.clientHeight ||
        !/^(auto|overlay|scroll)$/.test(window.getComputedStyle(el).overflowY)
      )
        continue
      if (!el.querySelector('[role=log],[role=article],[contenteditable=true]'))
        panes.set(el, (panes.get(el) ?? 0) + 1)
      break
    }
  }
  const pane = [...panes].sort((a, b) => b[1] - a[1])[0]?.[0]
  const bounds = pane?.getBoundingClientRect()
  const top = Math.max(0, bounds?.top ?? 0)
  const bottom = Math.min(window.innerHeight, bounds?.bottom ?? window.innerHeight)
  if (top >= bottom) return []
  const matches = (chat: Preview) =>
    chat.name === wanted?.name && (ig || chat.path === wanted?.path)
  const read = () => {
    const rows = []
    for (const button of (pane ?? root).querySelectorAll<HTMLElement>(selector)) {
      const item = rowFor(button)
      if (!item || item.box.top >= bottom || item.box.bottom <= top) continue
      rows.push({ chat: item.chat, key: item.key, y: item.box.top + (pane?.scrollTop ?? 0) })
    }
    return rows.sort((a, b) => a.y - b.y)
  }
  if (!pane) {
    const rows = read()
    const keys = new Set<string>()
    const repeated = new Set<string>()
    for (const { key } of rows) {
      if (keys.has(key)) repeated.add(key)
      keys.add(key)
    }
    return rows
      .filter(({ key, chat }) => !repeated.has(key) && (!wanted || matches(chat)))
      .map((i) => i.chat)
      .slice(0, 400)
  }

  const start = pane.scrollTop
  const height = pane.clientHeight
  const step = Math.max(1, Math.floor(Math.min(height, bottom - top) * 0.8))
  let interrupted = false
  let positioned = false
  const stop = () => {
    interrupted = true
  }
  const samePane = () =>
    !interrupted &&
    location.origin === origin &&
    location.pathname === pathname &&
    pane.isConnected &&
    main.isConnected &&
    visible(pane) &&
    root.contains(pane)
  // Background tabs can suspend animation frames. Watch recycled rows directly
  // and allow a short timeout for lists whose next rows are already rendered.
  const move = async (offset: number) => {
    if (Math.abs(pane.scrollTop - offset) >= 1) {
      const size = pane.scrollHeight
      const atEnd = offset + height >= size - 1
      await new Promise<void>((resolve) => {
        const done = () => {
          observer.disconnect()
          window.clearTimeout(timer)
          resolve()
        }
        // Both services can grow the list on demand. Don't mistake the
        // first paint at the tail for the end of an in-flight page request.
        const ready = () => {
          if (!samePane()) return done()
          if (atEnd) {
            if (pane.scrollHeight > size) done()
            return
          }
          // A pre-rendered row can already cover the next viewport.
          for (const button of pane.querySelectorAll<HTMLElement>(selector)) {
            const box = (ig ? button : button.parentElement)?.getBoundingClientRect()
            if (box && box.bottom >= bottom - 2 && box.top < bottom) return done()
          }
        }
        const observer = new window.MutationObserver(ready)
        observer.observe(pane, { childList: true, subtree: true, characterData: true })
        const timer = window.setTimeout(done, atEnd ? 450 : 110)
        pane.scrollTop = offset
        ready()
      })
    }
    // X replaces estimated row heights with actual sizes as the list loads.
    // Chrome clamps the scroll position when the estimated tail shrinks.
    const clamped = Math.max(0, Math.min(offset, pane.scrollHeight - height))
    return samePane() && (!ig || Math.abs(pane.scrollTop - clamped) < 2)
  }

  const events = ['wheel', 'touchstart', 'pointerdown', 'keydown']
  for (const type of events) pane.addEventListener(type, stop, true)
  try {
    let offset = 0
    let previous = new Map<number, string>()
    const found = new Map<string, { chat: Preview; y: number }>()
    const repeated = new Set<string>()
    const scanUntil = deadline - (wanted ? 1800 : 950)
    for (let page = 0; page < 120 && Date.now() < scanUntil; page++) {
      if (!(await move(offset))) return []
      const rows = read()
      if (!rows.length) break
      const seen = new Set<string>()
      for (const item of rows) {
        const { key, y } = item
        const prior = previous.get(Math.round(y))
        if (ig && prior && key !== prior) return []
        const first = found.get(key)
        if (seen.has(key) || (ig && first && Math.abs(first.y - y) > 2)) repeated.add(key)
        else if (!first && found.size < 400) found.set(key, item)
        seen.add(key)
      }
      previous = new Map(rows.map(({ y, key }) => [Math.round(y), key]))
      const next = Math.min(offset + step, pane.scrollHeight - height)
      if (found.size >= 400 || next - offset < 1 || (!ig && wanted?.path && found.has(wanted.path)))
        break
      offset = next
    }
    if (!samePane()) return []
    const rows = [...found.entries()].filter(([key]) => !repeated.has(key)).map(([, item]) => item)
    if (!wanted) return rows.map((item) => item.chat)
    const target = rows.find((item) => matches(item.chat))
    if (!target || Date.now() > deadline - 950) return []
    const at = Math.max(
      0,
      Math.min(pane.scrollHeight - height, Math.round(target.y - top - step / 3)),
    )
    if (!(await move(at))) return []
    const actual = read().filter(({ chat }) => matches(chat))
    if (actual.length !== 1 || (ig && Math.abs(actual[0].y - target.y) > 2)) return []
    positioned = true
    return [actual[0].chat]
  } finally {
    for (const type of events) pane.removeEventListener(type, stop, true)
    if (!positioned && samePane() && pane.scrollTop !== start) pane.scrollTop = start
  }
}
