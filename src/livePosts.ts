// Chrome serializes this function for the active tab. Keep all runtime helpers inside it.
export function readLivePosts() {
  type Post = {
    source: 'instagram' | 'x' | 'youtube'
    url: string
    title: string
    author?: string
    date?: string
    image?: string
    avatar?: string
    likes?: string
    replies?: string
    stamp?: string
    reel?: boolean
    video?: string
  }
  const posts: Post[] = []
  const seen = new Set<string>()
  const { origin, pathname, search } = location
  const instagram = origin === 'https://www.instagram.com' && pathname === '/'
  const twitter = origin === 'https://x.com' && (pathname === '/home' || pathname === '/')
  const youtube =
    origin === 'https://www.youtube.com' &&
    pathname === '/playlist' &&
    new URLSearchParams(search).get('list') === 'WL'
  if (!instagram && !twitter && !youtube) return posts

  function visible(node: HTMLElement) {
    return (
      !node.closest('[hidden], [aria-hidden="true"], [role="dialog"], aside') &&
      node.checkVisibility?.({ visibilityProperty: true }) !== false
    )
  }

  function text(node?: HTMLElement | null) {
    return (node?.innerText ?? node?.textContent ?? '').trim()
  }

  if (youtube) {
    for (const card of document.querySelectorAll<HTMLElement>('ytd-playlist-video-renderer')) {
      if (!visible(card)) continue
      const anchor = card.querySelector<HTMLAnchorElement>('a#video-title[href*="watch"]')
      if (!anchor || anchor.origin !== origin || anchor.pathname !== '/watch') continue
      const title = text(anchor) || anchor.title.trim()
      const video = new URLSearchParams(anchor.search).get('v')
      if (!title || !video || !/^[\w-]{11}$/.test(video) || seen.has(video)) continue
      const url = origin + '/watch?v=' + video
      const author = text(card.querySelector('ytd-channel-name a, #channel-name a'))
      posts.push({ source: 'youtube', video, url, title, author: author || undefined })
      seen.add(video)
      if (posts.length === 50) break
    }
    return posts
  }

  function image(article: HTMLElement, avatar = false) {
    const elements = article.querySelectorAll<HTMLImageElement | HTMLVideoElement>(
      'img, video[poster]',
    )
    for (const media of elements) {
      if (media.closest('article') !== article || !visible(media)) continue
      if (instagram) {
        const width =
          media.getBoundingClientRect().width || ('naturalWidth' in media ? media.naturalWidth : 0)
        if (avatar ? !width || width > 72 || media.tagName !== 'IMG' : width > 0 && width < 160)
          continue
      }
      const src =
        'naturalWidth' in media ? media.currentSrc || media.src : media.getAttribute('poster')
      if (!src || !URL.canParse(src)) continue
      const url = new URL(src)
      if (url.protocol !== 'https:' || url.username || url.password || url.port) continue
      const allowed = instagram
        ? url.hostname.endsWith('.cdninstagram.com') || url.hostname.endsWith('.fbcdn.net')
        : url.hostname === 'pbs.twimg.com' &&
          (avatar
            ? url.pathname.startsWith('/profile_images/')
            : /^\/(?:media|ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb)\//.test(
                url.pathname,
              ))
      if (allowed) return url.href
    }
  }

  function caption(article: HTMLElement, handle: string) {
    const selector = instagram
      ? 'span[dir="auto"] span[dir="auto"]'
      : '[data-testid="tweetText"], [lang]'
    for (const field of article.querySelectorAll<HTMLElement>(selector)) {
      if (
        field.closest('article') !== article ||
        field.closest('a, button, time') ||
        !visible(field)
      )
        continue
      const value = text(field)
      if (
        value &&
        value !== handle &&
        value !== '@' + handle &&
        !/^(?:more|más|see translation|ver traducción|follow|seguir|[·…])$/i.test(value)
      )
        return value.replace(/…?\s*(?:\nmore|\nmás)$/i, '').trim()
    }
    return ''
  }

  for (const article of document.querySelectorAll('article')) {
    if (!visible(article)) continue
    const anchors = [...article.querySelectorAll<HTMLAnchorElement>('a[href]')].filter(
      (a) => a.origin === origin && a.closest('article') === article,
    )
    const pattern = instagram
      ? /^\/(?:([\w.]+)\/)?(p|reel)\/([\w-]+)\/?$/
      : /^\/(\w+)\/(status)\/(\d+)(?:\/(?:photo|video)\/\d+)?\/?$/
    const match = anchors.map((a) => pattern.exec(a.pathname)).find((result) => result)
    if (!match || seen.has(match[3])) continue
    const [, username, type, id] = match
    const profile = anchors.find((a) => /^\/[\w.]+\/?$/.test(a.pathname))
    const handle = username || profile?.pathname.split('/')[1] || ''
    const url = instagram
      ? origin + '/' + type + '/' + id + '/'
      : origin + '/' + handle + '/status/' + id
    const stamp =
      text(article.querySelector('time')) ||
      (!instagram
        ? text(anchors.find((a) => a.pathname.includes('/status/') && /\d/.test(text(a))))
        : '')
    const count = (selector: string) => {
      const value = text(article.querySelector(selector))
      if (/^[\d.,]+(?:\s?[KMB]| mil)?$/i.test(value)) return value
    }
    const date = article.querySelector('time[datetime]')?.getAttribute('datetime')?.slice(0, 10)
    posts.push({
      source: instagram ? 'instagram' : 'x',
      url,
      title: caption(article, handle) || url,
      author: handle ? '@' + handle : undefined,
      image: image(article),
      avatar: image(article, true),
      stamp: stamp && stamp.length <= 22 ? stamp : undefined,
      likes: count(
        '[data-testid=like], [data-testid=unlike], button[aria-label*=" like" i], [role=button][aria-label*=" like" i], [role=button][aria-label*="me gusta" i], a[href$="/liked_by/"] span',
      ),
      replies: count(
        '[data-testid=reply],button[aria-label*=" repl" i], [role=button][aria-label*=" repl" i],[role=button][aria-label*="respuesta" i]',
      ),
      reel: (instagram && (type === 'reel' || !!article.querySelector('video'))) || undefined,
      date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined,
    })
    seen.add(id)
    if (posts.length === 50) break
  }
  return posts
}
