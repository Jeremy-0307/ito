export type ChatSite = 'whatsapp' | 'instagram' | 'x'
export type Preview = {
  name: string
  time: string
  preview: string
  unread: boolean
  avatar?: string
  path?: string
}
export type ChatRow = Preview & { site: ChatSite; messages?: Line[] }
export type ChatTarget = { name: string; tab: number; path?: string }
export type Line = { text: string; outgoing: boolean; time?: string; author?: string }

// Chrome injects just this function. Limit both reading and selection to the
// inbox list, including the open shadow root used by X Chat.
export function directList(site: 'x' | 'instagram', select?: { name: string; path?: string }) {
  const ig = site === 'instagram'
  const rows: Preview[] = []
  const { origin, pathname } = location
  if (
    ig
      ? origin !== 'https://www.instagram.com' ||
        !/^\/direct\/(?:inbox|t\/[\w-]+)\/?$/.test(pathname)
      : origin !== 'https://x.com' || !/^\/i\/chat(?:\/[\w:-]+)?\/?$/.test(pathname)
  )
    return { rows, opened: false }
  const main = document.querySelector('main')
  if (!main) return { rows, opened: false }
  const root = ig
    ? main
    : ([main, ...main.querySelectorAll('*')].find((e) =>
        e.shadowRoot?.querySelector('[role="listbox"]'),
      )?.shadowRoot ?? main)
  const targets: HTMLElement[] = []
  const selector = ig ? '[role="button"][tabindex="0"]' : '[role="listbox"] a[role="option"][href]'
  for (const button of root.querySelectorAll<HTMLElement>(selector)) {
    const node = ig ? button : button.parentElement
    if (
      !node ||
      node.closest('[hidden],[inert],[aria-hidden=true],[role=dialog]') ||
      node.checkVisibility?.({ visibilityProperty: true }) === false
    )
      continue
    const box = node.getBoundingClientRect()
    if (
      box.top >= window.innerHeight ||
      box.bottom <= 0 ||
      box.right <= 0 ||
      box.left >= window.innerWidth
    )
      continue
    const img = node.querySelector('img')
    const path = button.getAttribute('href') ?? ''
    if (
      ig
        ? !img || box.height > 106 || box.height < 44 || button.closest('[role=grid]')
        : !/^\/i\/chat\/[\w:-]+\/?$/.test(path)
    )
      continue
    const parts = ig
      ? [...node.querySelectorAll<HTMLElement>('span[dir=auto]')]
          .filter((s) => !s.querySelector('span[dir=auto]'))
          .map((s) => s.innerText.trim())
      : node.innerText
          .split('\n')
          .map((v) => v.trim())
          .filter(Boolean)
    const name = parts[0]
    if (!name || name.length > 512 || parts.length < 2) continue
    const preview = (ig ? parts[1] : parts.slice(2).join(' ')) ?? ''
    const time = (ig ? parts[2] : parts[1]) ?? ''
    const unread =
      /(?:^|\n)(?:Unread|No leído|Sin leer)(?:$|\n)/i.test(node.innerText) ||
      !!node.querySelector(
        '[aria-label="Unread" i],[aria-label="No leído" i],[aria-label="Sin leer" i]',
      )
    const src = img?.currentSrc || img?.src
    const avatar =
      src && /^https:\/\/(?:[\w.-]+\.(?:cdninstagram\.com|fbcdn\.net)|pbs\.twimg\.com)\//.test(src)
        ? src
        : undefined
    rows.push({
      name,
      preview: preview.split('\n')[0].slice(0, 240),
      time: time.slice(0, 30),
      unread,
      avatar,
      ...(!ig ? { path } : {}),
    })
    if (select?.name === name && (ig || select.path === path)) targets.push(button)
  }
  const opened = targets.length === 1
  if (opened) targets[0].click()
  return { rows, opened }
}

// Read a selected thread only after the source confirms the target. Never
// search the entire page for a conversation, type in a composer or send.
export function selectedThread(
  site: ChatSite,
  target: { name: string; path?: string },
): Line[] | null {
  const { origin, pathname } = location
  const lines: Line[] = []
  const text = (e?: HTMLElement | null) => e?.innerText?.trim() ?? ''
  function append(node: HTMLElement, container: Element, time?: string, author?: string) {
    if (
      node.closest('[hidden],[inert],[aria-hidden=true],[role=dialog],[contenteditable=true]') ||
      node.checkVisibility?.({ visibilityProperty: true }) === false
    )
      return
    const body = text(node)
    if (!body) return
    const box = node.getBoundingClientRect(),
      parent = container.getBoundingClientRect()
    const outgoing = box.left - parent.left > parent.right - box.right
    lines.push({
      text: body.slice(0, 10000),
      outgoing,
      time,
      author: outgoing ? undefined : author,
    })
  }
  if (site === 'whatsapp') {
    if (origin !== 'https://web.whatsapp.com' || pathname !== '/') return null
    const main = document.querySelector('#main')
    if (!main) return null
    const header =
      main.querySelector<HTMLElement>('[data-testid=conversation-info-header-chat-title-name]') ??
      main.querySelector<HTMLElement>('header span[title]')
    if (text(header) !== target.name) return null
    for (const row of main.querySelectorAll<HTMLElement>(
      '[data-testid=conversation-panel-messages] [role=row],.message-in,.message-out',
    )) {
      const content = row.querySelector<HTMLElement>('[data-pre-plain-text]')
      const body = content?.querySelector<HTMLElement>(
        '[data-testid=selectable-text],span.selectable-text',
      )
      if (!body || body.closest('[data-testid=quoted-message]')) continue
      const meta = content?.getAttribute('data-pre-plain-text')?.match(/^\[([^\]]+)\]\s*(.*?):\s*$/)
      append(body, main, meta?.[1] || text(row.querySelector('[data-testid=msg-meta]')), meta?.[2])
    }
  } else if (site === 'instagram') {
    if (origin !== 'https://www.instagram.com' || !/^\/direct\/t\/[\w-]+\/?$/.test(pathname))
      return null
    const main = document.querySelector('main')
    if (!main || text([...main.querySelectorAll<HTMLElement>('h2')].at(-1)) !== target.name)
      return null
    for (const row of main.querySelectorAll<HTMLElement>('[role=group] [role=article]')) {
      const group = row.closest('[role=group]')!
      const body = row.querySelector<HTMLElement>('[role=presentation] [dir=auto], div[dir=auto]')
      if (body) append(body, group, text(group.querySelector('time')))
    }
  } else {
    if (
      origin !== 'https://x.com' ||
      !/^\/i\/chat\/[\w:-]+\/?$/.test(pathname) ||
      pathname !== target.path
    )
      return null
    const main = document.querySelector('main')
    if (!main) return null
    const root =
      [main, ...main.querySelectorAll('*')].find((e) =>
        e.shadowRoot?.querySelector('[role=listbox]'),
      )?.shadowRoot ?? main
    const current = [...root.querySelectorAll<HTMLElement>('[role=listbox] a[role=option]')].find(
      (el) => el.getAttribute('href') === pathname,
    )
    const log = root.querySelector('[role=log]')
    if (!log || text(current?.parentElement).split('\n')[0].trim() !== target.name) return null
    for (const body of log.querySelectorAll<HTMLElement>('[data-testid^="message-text-"]')) {
      const holder = body.parentElement?.closest('[data-testid^="message-"]')
      const meta = [...(holder?.querySelectorAll<HTMLElement>(':scope > span') ?? [])].map(text)
      append(
        body,
        log,
        meta.find((t) => /\d:\d/.test(t)),
        meta[0],
      )
    }
  }
  return lines.slice(-100)
}
