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
  /** For albums this also includes the cover stored in image. */
  images?: string[]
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
  const excluded =
    '[hidden],[inert],[aria-hidden=true],[role=dialog],[role=textbox],[contenteditable=true],blockquote,' +
    '[data-testid*="quoted" i],[data-testid*="reply-preview" i],[data-testid*="composer" i]'
  const visible = (node: Element) =>
    !node.closest(excluded) && node.checkVisibility?.({ visibilityProperty: true }) !== false

  // Source tabs can render private attachments from object URLs that have
  // no meaning in Ito. Read pixels only from an already displayed image.
  type Photo = { src: string; img: HTMLImageElement }
  const photos = new WeakMap<Line, Photo[]>()
  const protectedMedia =
    '[data-testid*="view-once" i],[data-icon*="view-once" i],[data-testid*="ephemeral" i],' +
    '[data-testid*="spoiler" i],[class*="spoiler" i],[aria-label*="spoiler" i],' +
    '[aria-label*="view once" i],[aria-label*="una sola vez" i],[data-testid*="sensitive" i],' +
    '[aria-label*="sensitive content" i],[aria-label*="contenido delicado" i]'
  const decoration =
    '[data-testid*="avatar" i],[data-testid*="emoji" i],[data-testid*="reaction" i],' +
    '[class*="emoji" i],[class*="avatar" i],[alt*="profile picture" i],[alt*="profile photo" i],' +
    '[alt*="foto de perfil" i],[alt*="avatar" i]'
  function photosIn(root: Element) {
    const found: Photo[] = []
    const images = root.querySelectorAll('img')
    if (!images.length || root.closest(protectedMedia) || root.querySelector(protectedMedia))
      return found
    for (const img of images) {
      const src = img.currentSrc || img.src
      if (!src || !visible(img) || img.closest(decoration) || found.some((p) => p.src === src))
        continue
      const box = img.getBoundingClientRect()
      if (Math.min(box.width, box.height) < 72 || Math.max(box.width, box.height) < 100) continue
      let masked = false
      for (let el: Element | null = img; el; el = el.parentElement) {
        const style = window.getComputedStyle(el)
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          style.opacity === '0' ||
          style.filter?.includes('blur(')
        ) {
          masked = true
          break
        }
        if (el === root) break
      }
      if (masked || img.checkVisibility?.({ opacityProperty: true }) === false) continue
      if (
        src.startsWith('blob:' + origin + '/') ||
        /^data:image\/(?:jpeg|png|webp|gif|avif);base64,/i.test(src)
      ) {
        if (!img.complete || !img.naturalWidth || !img.naturalHeight) continue
      } else {
        if (src.length > 8192) continue
        const trusted = wa
          ? /^https:\/\/[\w.-]+\.cdn\.whatsapp\.net\//.test(src)
          : site === 'instagram'
            ? /^https:\/\/[\w.-]+\.(?:cdninstagram\.com|fbcdn\.net)\//.test(src)
            : /^https:\/\/pbs\.twimg\.com\/(?:media|ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb)\//.test(
                src,
              )
        if (!trusted) continue
      }
      found.push({ img, src })
      if (found.length === 4) break
    }
    return found
  }

  function toJpeg(img: HTMLImageElement, limit: number) {
    try {
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')
      if (!context) return
      for (const size of [1024, 512]) {
        const scale = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight))
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
        context.drawImage(img, 0, 0, canvas.width, canvas.height)
        const jpeg = canvas.toDataURL('image/jpeg', 0.8)
        if (
          jpeg.length <= Math.min(350_000, limit) &&
          /^data:image\/jpeg;base64,[a-zA-Z0-9+/]+={0,2}$/.test(jpeg)
        )
          return jpeg
      }
    } catch {
      // The image may have been revoked or drawing blocked by the browser.
    }
  }

  // Encode only the page we return, never intermediate virtual scrolls.
  // Cap both an individual JPEG and the total message sent through Chrome.
  function withPhotos(page: Line[]) {
    let remaining = 3_000_000
    for (let i = page.length - 1; i >= 0 && remaining > 0; i--) {
      const line = page[i]
      const album = photos.get(line)
      if (!album) continue
      const images: string[] = []
      for (const { img, src } of album) {
        const copies = album.length > 1 && !images.length ? 2 : 1
        const budget = remaining / copies
        const image = src.startsWith('https://') ? src : toJpeg(img, budget)
        if (!image || image.length > budget) continue
        images.push(image)
        remaining -= copies * image.length
      }
      if (images.length) line.image = images[0]
      if (images.length > 1) line.images = images
    }
    return page.filter((line) => line.text || line.links?.length || line.image)
  }

  // Some shares are cards with only a linked thumbnail. Limit the scan to
  // the message itself. Never follow redirects or retain tracking queries.
  function cardLinks(root: Element) {
    const found = new Set<string>()
    for (const a of root.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      if (a.protocol !== 'https:' || a.username || a.password || a.port || !visible(a)) continue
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
    if (!visible(node)) return
    const body = cardOnly ? '' : text(node)
    const links = cardLinks(cards)
    const album = photosIn(cards)
    const image = album[0]?.img
    if (!body && !links.length && !image) return
    // A short reply can sit left of center inside a wide outgoing quote.
    const bubble = site === 'whatsapp' ? node.closest('[data-pre-plain-text]') : null
    const box = (bubble ?? (cardOnly && image ? image : node)).getBoundingClientRect(),
      parent = container.getBoundingClientRect()
    const outgoing = sent ?? box.left - parent.left > parent.right - box.right
    // Only stable identifiers exposed by the rendered message. Do not log them.
    const id =
      site === 'whatsapp'
        ? (node.closest('[data-id]') ?? image?.closest('[data-id]'))?.getAttribute('data-id')
        : site === 'instagram'
          ? cards.getAttribute('data-message-id') || cards.getAttribute('data-item-id')
          : cards.getAttribute('data-testid') || node.getAttribute('data-testid')
    const peer = site === 'whatsapp' && id?.match(/^(?:true|false)_([^_]+@[^_]+)_/i)?.[1]
    const threadKey = site === 'whatsapp' ? peer && 'whatsapp/' + peer : pathname.replace(/\/$/, '')
    if (!wa) anchors.push(cards)
    const line: Line = {
      ...(id ? { id } : {}),
      ...(threadKey ? { threadKey } : {}),
      text: body.slice(0, 10000),
      outgoing,
      time,
      author: outgoing ? undefined : author,
      ...(links.length ? { links } : {}),
    }
    if (image) photos.set(line, album)
    lines.push(line)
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
      // A photo can be a sibling of its caption, or have no metadata block.
      // Visit the message once even when both row and direction wrappers exist.
      const messages =
        '[data-testid=conversation-panel-messages] [role=row],.message-in,.message-out'
      for (const row of main.querySelectorAll<HTMLElement>(messages)) {
        if (row.parentElement?.closest(messages) || !visible(row)) continue
        const content = [...row.querySelectorAll<HTMLElement>('[data-pre-plain-text]')].find(
          visible,
        )
        if (!content && !row.querySelector('img')) continue
        const body = [
          ...(content ?? row).querySelectorAll<HTMLElement>(
            '[data-testid=selectable-text],span.selectable-text',
          ),
        ].find(visible)
        const meta = content
          ?.getAttribute('data-pre-plain-text')
          ?.match(/^\[([^\]]+)\]\s*(.*?):\s*$/)
        const direction =
          (content ?? row).closest('.message-out,.message-in') ??
          row.querySelector('.message-out,.message-in')
        const sent =
          direction?.matches('.message-out') || row.querySelector('[data-icon=tail-out]')
            ? true
            : direction?.matches('.message-in') || row.querySelector('[data-icon=tail-in]')
              ? false
              : undefined
        const count = lines.length
        append(
          body ?? content ?? row,
          main,
          meta?.[1] || text(row.querySelector('[data-testid=msg-meta]')),
          meta?.[2],
          row,
          !body,
          sent,
        )
        if (lines.length > count) anchors.push(content ?? row)
      }
      return new Set(lines.map((line) => line.threadKey).filter(Boolean)).size <= 1
    }
    if (site === 'instagram') {
      if (origin !== 'https://www.instagram.com' || !/^\/direct\/t\/[\w-]+\/?$/.test(pathname))
        return false
      if (text([...main.querySelectorAll<HTMLElement>('h2')].at(-1)) !== target.name) return false
      for (const row of main.querySelectorAll<HTMLElement>('[role=group] [role=article]')) {
        const group = row.closest('[role=group]')!
        const body = [
          ...row.querySelectorAll<HTMLElement>(
            '[role=presentation] [dir=auto], div[dir=auto], span[dir=auto]',
          ),
        ].find(visible)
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
      '[data-testid^="message-text-"], a[href], img',
    )) {
      if (!visible(node)) continue
      // A nested message-image-* element can sit beside a message-text-* caption.
      const holder = node.parentElement?.closest<HTMLElement>(
        '[data-testid^="message-"]:not([data-testid^="message-text-"],[data-testid^="message-image-"],[data-testid^="message-media-"],[data-testid="message-group"],[data-testid="message-list"])',
      )
      if (holder && !log.contains(holder)) continue
      const cardOnly = !node.matches('[data-testid^="message-text-"]')
      if (cardOnly) {
        if (
          !holder ||
          visitedCards.has(holder) ||
          [...holder.querySelectorAll('[data-testid^="message-text-"]')].some(visible)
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
  if (!target.older) return withPhotos(lines.slice(-100))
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
  // Compare signed CDN paths, or short-lived object references for local
  // images. Never stringify their pixels for the paging boundary.
  const temporary = new Map<string, number>()
  const photoKey = ({ src }: Photo) => {
    if (src.startsWith('https://')) return new window.URL(src).pathname
    if (!temporary.has(src)) temporary.set(src, temporary.size)
    return temporary.get(src)
  }
  const signature = (line: Line) =>
    line.id
      ? 'id:' + line.id
      : JSON.stringify([
          line.time,
          line.author,
          line.outgoing,
          line.text,
          line.links,
          !line.links?.length ? photos.get(line)?.map(photoKey) : undefined,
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
    return withPhotos(lines.slice(Math.max(0, end - 100), end))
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
        if (lines.length)
          return finish(scroller.contains(anchors[0]) ? withPhotos(lines.slice(-100)) : null)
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
