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
  target: {
    name: string
    path?: string
    older?: boolean
    before?: string
    threadKey?: string
    loaded?: number
  },
): Line[] | null | Promise<Line[] | null> {
  const { origin, pathname } = location
  const wa = site === 'whatsapp'
  if (
    !target.name.trim() ||
    (!wa &&
      target.threadKey !== undefined &&
      target.threadKey.replace(/\/$/, '') !== pathname.replace(/\/$/, ''))
  )
    return null
  const selector = wa ? '#main' : 'main'
  const main = document.querySelector(selector)
  if (!main) return null
  const anchors: Element[] = []
  let xLog: HTMLElement | null = null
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
    if (!wa) anchors.push(cards)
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
  const read = () => {
    if (
      location.origin !== origin ||
      location.pathname !== pathname ||
      document.querySelector(selector) !== main
    )
      return false
    anchors.length = lines.length = 0
    if (wa) {
      if (origin !== 'https://web.whatsapp.com' || pathname !== '/') return false
      const header =
        main.querySelector<HTMLElement>('[data-testid=conversation-info-header-chat-title-name]') ??
        main.querySelector<HTMLElement>('header span[title]')
      if (text(header) !== target.name) return false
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
    if (site === 'instagram') {
      if (origin !== 'https://www.instagram.com' || !/^\/direct\/t\/[\w-]+\/?$/.test(pathname))
        return false
      if (text([...main.querySelectorAll<HTMLElement>('h2')].at(-1)) !== target.name) return false
      for (const row of main.querySelectorAll<HTMLElement>('[role=group] [role=article]')) {
        const group = row.closest('[role=group]')!
        const body = row.querySelector<HTMLElement>(
          '[role=presentation] [dir=auto], div[dir=auto], span[dir=auto]',
        )
        const stamp = group.querySelector('time')
        append(body ?? row, group, stamp?.dateTime || text(stamp), undefined, row, !body)
      }
      return true
    }
    if (
      origin !== 'https://x.com' ||
      !/^\/i\/chat\/[\w:-]+\/?$/.test(pathname) ||
      pathname !== target.path
    )
      return false
    const root =
      [main, ...main.querySelectorAll('*')].find((e) =>
        e.shadowRoot?.querySelector('[role=listbox]'),
      )?.shadowRoot ?? main
    const current = [...root.querySelectorAll<HTMLElement>('[role=listbox] a[role=option]')].find(
      (el) => el.getAttribute('href') === pathname,
    )
    const log = root.querySelector<HTMLElement>('[role=log]')
    if (!log || text(current?.parentElement).split('\n')[0].trim() !== target.name) return false
    xLog = log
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
    return true
  }
  if (!read()) return null
  if (!target.older) return lines.slice(-100)
  if (!lines.length && (wa || target.before)) return target.before ? null : []
  const empty = !lines.length

  // Page earlier rows already in the DOM before scrolling the service. Some
  // Instagram rows have no public ID, so use a unique run of neighbours to
  // recognize the boundary after a scroll, including repeated short replies.
  const count =
    wa || !Number.isInteger(target.loaded) ? 100 : Math.max(100, Math.min(2500, target.loaded!))
  const first = target.before
    ? lines.findIndex((line) => line.id === target.before)
    : Math.max(0, lines.length - count)
  // X may pin a background tab to the latest message even after an earlier
  // page has been delivered. Walk its own log back to the exact saved ID.
  const seeking = first < 0 && site === 'x' && !!target.before && !!target.loaded
  if (first < 0 && !seeking) return null
  const signature = (line: Line) =>
    line.id
      ? 'id:' + line.id
      : JSON.stringify([
          line.time,
          line.author,
          line.outgoing,
          line.text,
          line.links,
          !line.links?.length && line.image ? new window.URL(line.image).pathname : undefined,
        ])
  const span = wa || lines[first]?.id ? 1 : 5
  const original = lines.map(signature)
  const unique = (keys: string[], match: string[]) => {
    let found = -1
    for (let i = 0; i <= keys.length - match.length; i++) {
      if (!match.every((k, j) => keys[i + j] === k)) continue
      if (found !== -1) return -1
      found = i
    }
    return found
  }
  const match = seeking ? ['id:' + target.before] : original.slice(first, first + span)
  const locate = () => {
    const keys = lines.map(signature)
    const exact = unique(keys, match)
    if (exact >= 0 || match.length < 2) return exact
    // Instagram can recycle the newer cards as their thumbnails move out
    // of view. A shorter trailing run must still be unique in both windows.
    for (let size = match.length - 1; size > 0; size--) {
      const part = match.slice(0, size)
      if (unique(original, part) !== first) break
      const index = unique(keys, part)
      if (index >= 0 && index + size === keys.length) return index
    }
    return -1
  }
  const page = (index: number) => {
    // Include enough of the previously loaded page for the local text store
    // to recognize overlap even when some image-only shares are transient.
    let end = index + (wa ? 3 : 12)
    if (!wa) {
      let retained = 0
      for (let i = index; i < Math.min(lines.length, index + 32); i++) {
        if (lines[i].text || lines[i].links?.length) retained++
        if (retained >= 3) break
        end = Math.max(end, i + 2)
      }
    }
    return lines.slice(Math.max(0, end - 100), end)
  }
  if (!empty && !seeking && unique(original, match) !== first) return null
  if (first > 0) return page(first)

  // A conversation can end in unrecognized attachments. For a blank text
  // window use only a unique message panel, never the inbox or the page.
  const canScroll = (el: HTMLElement) =>
    el.clientHeight > 0 &&
    el.scrollHeight > el.clientHeight &&
    /^(auto|scroll|overlay)$/.test(window.getComputedStyle(el).overflowY)
  const oldest = anchors[0]
  let panel: HTMLElement | null = oldest?.parentElement ?? xLog
  if (empty && site === 'instagram') {
    const candidates = [...main.querySelectorAll('div')].filter(
      (el) =>
        el.clientHeight > 100 &&
        canScroll(el) &&
        window.getComputedStyle(el).flexDirection === 'column-reverse' &&
        !el.closest('[role=navigation],[role=dialog],[hidden],[inert],[aria-hidden=true]') &&
        !el.querySelector('[contenteditable=true],[role=listbox]'),
    )
    if (candidates.length !== 1) return []
    panel = candidates[0]
  }
  while (panel && panel !== main) {
    if (canScroll(panel) && (empty || panel.contains(anchors.at(-1)!))) break
    panel = panel.parentElement
  }
  if (!panel || panel === main || (!wa && panel.querySelector('[role=listbox]'))) return []
  const scroller = panel
  // Position the first known row inside the viewport. Relative movement
  // also works when Instagram's reversed flex pane starts at scrollTop 0.
  const box = scroller.getBoundingClientRect()
  const step = scroller.clientHeight * 0.65
  const offset = empty
    ? -step
    : wa
      ? oldest.getBoundingClientRect().bottom - box.bottom
      : oldest.getBoundingClientRect().top - box.top - step
  // X can mount the previous messages for less than one background timer
  // tick before jumping back to the newest row. Inspect the same verified
  // panel as soon as it changes. Keep a timer for already-rendered rows.
  return new Promise<Line[] | null>((resolve) => {
    let tick = 0
    let timer: number
    let done = false
    const finish = (result: Line[] | null) => {
      if (done) return
      done = true
      observer.disconnect()
      if (seeking) for (const type of events) scroller.removeEventListener(type, interrupt, true)
      window.clearTimeout(timer)
      resolve(result)
    }
    const visited = new Set([lines[0]?.id])
    let nextTop = Math.max(0, scroller.scrollTop + Math.min(-1, offset))
    const inspect = (last = false) => {
      if (done) return
      if (!scroller.isConnected || !read()) return finish(null)
      if (empty) {
        if (lines.length) return finish(scroller.contains(anchors[0]) ? lines.slice(-100) : null)
        if (last) finish([])
        return
      }
      const index = locate()
      const head = lines[0]?.id
      // A recycled window can be visible for only one DOM update. Advance
      // only through distinct older windows, and never return an unanchored page.
      if (
        seeking &&
        index <= 0 &&
        head &&
        !visited.has(head) &&
        visited.size < 18 &&
        nextTop > 0 &&
        !last
      ) {
        visited.add(head)
        const top = scroller.scrollTop + anchors[0].getBoundingClientRect().top - box.top
        nextTop = Math.max(0, Math.min(nextTop - step, top - step))
        scroller.scrollTop = nextTop
        return
      }
      if (index < 0) {
        if (last) finish(null)
        return
      }
      if (!scroller.contains(anchors[index])) return finish(null)
      if (index > 0) return finish(page(index))
      if (last) finish([])
    }
    const observer = new window.MutationObserver(() => inspect())
    observer.observe(scroller, { childList: true, subtree: true, characterData: true })
    // A layout update can undo the move that was made while mounting
    // the previous batch. Resume from the furthest requested position,
    // stopping on interaction, an expired request or a changed conversation.
    const interrupt = () => finish(null)
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown']
    if (seeking) for (const type of events) scroller.addEventListener(type, interrupt, true)
    const check = () => {
      inspect(++tick === 5)
      if (done) return
      if (seeking && scroller.scrollTop > nextTop + 2) scroller.scrollTop = nextTop
      if (!done) timer = window.setTimeout(check, 300)
    }
    timer = window.setTimeout(check, 300)
    scroller.scrollTop += Math.min(-1, offset)
    inspect()
  })
}
