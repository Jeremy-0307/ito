export type ChatSite = 'whatsapp' | 'instagram' | 'x'
export type Preview = {
  name: string
  time: string
  preview: string
  unread: boolean
  avatar?: string
  path?: string
}
export type ChatRow = Preview & {
  site: ChatSite
  messages?: Line[]
  threadKey?: string
  cached?: boolean
  indexed?: boolean
}
export type ChatTarget = { name: string; tab: number; path?: string }
export type Line = {
  id?: string
  threadKey?: string
  text: string
  outgoing: boolean
  time?: string
  author?: string
  links?: string[]
  image?: string
}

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
  target: { name: string; path?: string; older?: boolean; before?: string },
): Line[] | null | Promise<Line[] | null> {
  if (target.older && site !== 'whatsapp') return null
  const { origin, pathname } = location
  const lines: Line[] = []
  const text = (e?: HTMLElement | null) => e?.innerText?.trim() ?? ''
  // Some shares are cards with only a linked thumbnail. Limit the scan to
  // the message itself. Never follow redirects or retain tracking queries.
  function cardLinks(root: Element) {
    const found = new Set<string>()
    for (const a of root.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      if (
        a.protocol !== 'https:' ||
        a.username ||
        a.password ||
        a.port ||
        a.closest(
          '[hidden],[inert],[aria-hidden=true],[role=dialog],[contenteditable=true],[data-testid=quoted-message]',
        ) ||
        a.checkVisibility?.({ visibilityProperty: true }) === false
      )
        continue
      const host = a.hostname.replace(/^www\./, '')
      const path = a.pathname
      const base = a.origin + path
      if (
        (host === 'instagram.com' &&
          /^\/(?!share\/)(?:[\w.]+\/)?(?:p|reels?)\/[\w-]{1,64}\/?$/.test(path)) ||
        (/^(?:mobile\.)?(?:x|twitter)\.com$/.test(host) &&
          /^\/(?:\w{1,15}|i\/web)\/status\/\d{1,20}(?:\/(?:photo|video)\/\d+)?\/?$/.test(path)) ||
        (host === 'youtu.be' && /^\/[\w-]{11}\/?$/.test(path)) ||
        (/^(?:(?:m|music)\.)?youtube\.com$/.test(host) &&
          /^\/(?:shorts|live|embed)\/[\w-]{11}\/?$/.test(path))
      )
        found.add(base)
      if (/^(?:(?:m|music)\.)?youtube\.com$/.test(host) && path === '/watch') {
        const id = /[?&]v=([\w-]{11})(?:&|$)/.exec(a.search)?.[1]
        if (id) found.add(base + '?v=' + id)
      }
      if (found.size === 8) break
    }
    return [...found]
  }
  function append(
    node: HTMLElement,
    container: Element,
    time?: string,
    author?: string,
    cards: Element = node,
    cardOnly = false,
    sent?: boolean,
  ) {
    if (
      node.closest('[hidden],[inert],[aria-hidden=true],[role=dialog],[contenteditable=true]') ||
      node.checkVisibility?.({ visibilityProperty: true }) === false
    )
      return
    const body = cardOnly ? '' : text(node)
    const links = cardLinks(cards)
    // A shared Instagram post can be a thumbnail with just an author link.
    // Read only a rendered attachment, excluding avatars and hidden images.
    const image =
      site === 'instagram' && cards.querySelector('a[href]')
        ? [...cards.querySelectorAll('img')].find((img) => {
            const rect = img.getBoundingClientRect()
            return (
              rect.width >= 100 &&
              rect.height >= 72 &&
              !img.closest('[hidden],[inert],[aria-hidden=true],[role=dialog]') &&
              img.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) !==
                false &&
              /^https:\/\/[\w.-]+\.(?:cdninstagram\.com|fbcdn\.net)\//.test(
                img.currentSrc || img.src,
              )
            )
          })
        : undefined
    if (!body && !links.length && !image) return
    // A short reply can sit left of center inside a wide outgoing quote.
    const bubble = site === 'whatsapp' ? node.closest('[data-pre-plain-text]') : null
    const box = (bubble ?? node).getBoundingClientRect(),
      parent = container.getBoundingClientRect()
    const outgoing = sent ?? box.left - parent.left > parent.right - box.right
    // Only stable identifiers exposed by the rendered message. Do not log them.
    const id =
      site === 'whatsapp'
        ? bubble?.closest('[data-id]')?.getAttribute('data-id')
        : site === 'instagram'
          ? cards.getAttribute('data-message-id') || cards.getAttribute('data-item-id')
          : cards.getAttribute('data-testid') || node.getAttribute('data-testid')
    const peer = site === 'whatsapp' && id?.match(/^(?:true|false)_([^_]+@[^_]+)_/i)?.[1]
    const threadKey = site === 'whatsapp' ? peer && 'whatsapp/' + peer : pathname.replace(/\/$/, '')
    lines.push({
      ...(id ? { id } : {}),
      ...(threadKey ? { threadKey } : {}),
      text: body.slice(0, 10000),
      outgoing,
      time,
      author: outgoing ? undefined : author,
      ...(links.length ? { links } : {}),
      ...(image ? { image: image.currentSrc || image.src } : {}),
    })
  }
  if (site === 'whatsapp') {
    if (origin !== 'https://web.whatsapp.com' || pathname !== '/') return null
    const main = document.querySelector('#main')
    if (!main) return null
    const anchors: HTMLElement[] = []
    const read = () => {
      if (
        location.origin !== origin ||
        location.pathname !== pathname ||
        document.querySelector('#main') !== main
      )
        return false
      const header =
        main.querySelector<HTMLElement>('[data-testid=conversation-info-header-chat-title-name]') ??
        main.querySelector<HTMLElement>('header span[title]')
      if (!target.name.trim() || text(header) !== target.name) return false
      anchors.length = lines.length = 0
      // A message can match both a row and a nested direction wrapper. Iterate
      // its metadata node once and skip the quoted excerpt, not the reply.
      for (const content of main.querySelectorAll<HTMLElement>(
        ':is([data-testid=conversation-panel-messages] [role=row],.message-in,.message-out) [data-pre-plain-text]',
      )) {
        const row = content.closest<HTMLElement>('[role=row],.message-in,.message-out')!
        const body = [
          ...content.querySelectorAll<HTMLElement>(
            '[data-testid=selectable-text],span.selectable-text',
          ),
        ].find(
          (n) =>
            n.closest('[data-pre-plain-text]') === content &&
            !n.closest('[data-testid=quoted-message],[hidden],[aria-hidden=true],[inert]') &&
            n.checkVisibility?.({ visibilityProperty: true }) !== false,
        )
        if (!body) continue
        const meta = content
          .getAttribute('data-pre-plain-text')
          ?.match(/^\[([^\]]+)\]\s*(.*?):\s*$/)
        const sent =
          content.closest('.message-out') || row.querySelector('[data-icon=tail-out]')
            ? true
            : content.closest('.message-in') || row.querySelector('[data-icon=tail-in]')
              ? false
              : undefined
        const count = lines.length
        append(
          body,
          main,
          meta?.[1] || text(row.querySelector('[data-testid=msg-meta]')),
          meta?.[2],
          body,
          false,
          sent,
        )
        if (lines.length > count) anchors.push(content)
      }
      return new Set(lines.map((line) => line.threadKey).filter(Boolean)).size <= 1
    }
    if (!read()) return null
    if (target.older) {
      // The normal reader returns the newest 100. Page any earlier rendered rows
      // first, keeping a short overlap so the caller can verify the join.
      const first = target.before
        ? lines.findIndex((line) => line.id === target.before)
        : Math.max(0, lines.length - 100)
      if (!lines.length) return target.before ? null : []
      if (first < 0) return null
      const anchor = lines[first]
      const signature = (line: Line) =>
        JSON.stringify([line.time, line.author, line.outgoing, line.text])
      const matches = (line: Line) =>
        anchor.id ? line.id === anchor.id : !line.id && signature(line) === signature(anchor)
      const page = (index: number) => lines.slice(Math.max(0, index - 97), index + 3)
      if (lines.filter(matches).length !== 1) return null
      if (first > 0) return page(first)
      const oldest = anchors[0]
      let scroller = oldest.parentElement
      while (scroller && scroller !== main) {
        if (
          scroller.clientHeight > 0 &&
          scroller.scrollHeight > scroller.clientHeight &&
          /^(auto|scroll|overlay)$/.test(window.getComputedStyle(scroller).overflowY)
        )
          break
        scroller = scroller.parentElement
      }
      if (!scroller || scroller === main) return []
      // One upward scroll per explicit request. Never scroll the sidebar or
      // page, focus the tab, or click anything to make history available.
      const panel = scroller
      const offset = oldest.getBoundingClientRect().bottom - panel.getBoundingClientRect().bottom
      panel.scrollTop += Math.min(-1, offset)
      return (async () => {
        for (let attempt = 0; attempt < 5; attempt++) {
          await new Promise((resolve) => window.setTimeout(resolve, 300))
          if (!panel.isConnected || !read()) return null
          const index = lines.findIndex(matches)
          if (index < 0 || lines.filter(matches).length !== 1 || !panel.contains(anchors[index]))
            return null
          if (index > 0) return page(index)
        }
        return []
      })()
    }
  } else if (site === 'instagram') {
    if (origin !== 'https://www.instagram.com' || !/^\/direct\/t\/[\w-]+\/?$/.test(pathname))
      return null
    const main = document.querySelector('main')
    if (!main || text([...main.querySelectorAll<HTMLElement>('h2')].at(-1)) !== target.name)
      return null
    for (const row of main.querySelectorAll<HTMLElement>('[role=group] [role=article]')) {
      const group = row.closest('[role=group]')!
      const body = row.querySelector<HTMLElement>(
        '[role=presentation] [dir=auto], div[dir=auto], span[dir=auto]',
      )
      const stamp = group.querySelector('time')
      append(body ?? row, group, stamp?.dateTime || text(stamp), undefined, row, !body)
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
    const visitedCards = new Set<Element>()
    for (const node of log.querySelectorAll<HTMLElement>(
      '[data-testid^="message-text-"], a[href]',
    )) {
      const holder = node.parentElement?.closest<HTMLElement>(
        '[data-testid^="message-"]:not([data-testid^="message-text-"])',
      )
      const cardOnly = !node.matches('[data-testid^="message-text-"]')
      if (cardOnly) {
        if (
          !holder ||
          visitedCards.has(holder) ||
          holder.querySelector('[data-testid^="message-text-"]')
        )
          continue
        visitedCards.add(holder)
      }
      const meta = [...(holder?.querySelectorAll<HTMLElement>(':scope > span') ?? [])].map(text)
      append(
        node,
        log,
        meta.find((t) => /\d:\d/.test(t)),
        meta[0],
        holder ?? node,
        cardOnly,
      )
    }
  }
  return lines.slice(-100)
}
