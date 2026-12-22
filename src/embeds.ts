import type { Entry } from './data.ts'

type Post = Pick<Entry, 'title' | 'url' | 'video' | 'reel'> & {
  source: 'youtube' | 'instagram' | 'x'
}

// Rebuild both the permalink and the frame URL from a post identifier.
// Chat text, tracking parameters and arbitrary URLs never become frame URLs.
export function postFromUrl(raw: string): Post | undefined {
  if (!raw || raw.length > 4096 || !URL.canParse(raw)) return
  const url = new URL(raw)
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return
  const host = url.hostname.replace(/^www\./, '')
  const path = url.pathname
  if (['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'].includes(host)) {
    const video =
      host === 'youtu.be'
        ? /^\/([\w-]{11})\/?$/.exec(path)?.[1]
        : path === '/watch'
          ? url.searchParams.get('v')
          : /^\/(?:shorts|live|embed)\/([\w-]{11})\/?$/.exec(path)?.[1]
    if (!video || !/^[\w-]{11}$/.test(video)) return
    return {
      source: 'youtube',
      video,
      title: 'YouTube video',
      url: 'https://www.youtube.com/watch?v=' + video,
    }
  }
  if (host === 'instagram.com') {
    const parts = /^\/(?!share\/)(?:[\w.]+\/)?(p|reels?)\/([\w-]{1,64})\/?$/.exec(path)
    if (!parts) return
    const reel = parts[1] !== 'p'
    return {
      source: 'instagram',
      reel,
      title: reel ? 'Instagram reel' : 'Instagram post',
      url: 'https://www.instagram.com/' + (reel ? 'reel/' : 'p/') + parts[2] + '/',
    }
  }
  if (['twitter.com', 'x.com', 'mobile.twitter.com', 'mobile.x.com'].includes(host)) {
    const parts = /^\/(\w{1,15}|i\/web)\/status\/(\d{1,20})(?:\/(?:photo|video)\/\d+)?\/?$/.exec(
      path,
    )
    if (parts)
      return {
        source: 'x',
        title: 'X post',
        url: 'https://x.com/' + parts[1] + '/status/' + parts[2],
      }
  }
}

export function embedFor(item: Entry, light = false) {
  const post = !item.restricted && postFromUrl(item.url)
  if (!post || post.source !== item.source) return
  const src =
    post.source === 'youtube'
      ? 'https://www.youtube-nocookie.com/embed/' + post.video
      : post.source === 'instagram'
        ? post.url + 'embed/captioned/'
        : 'https://platform.twitter.com/embed/Tweet.html?dnt=true&conversation=none&theme=' +
          (light ? 'light' : 'dark') +
          '&id=' +
          post.url.split('/').at(-1)
  return { src, title: post.title, source: post.source }
}

export function sharedPosts(text: string, links: string[] = []) {
  const parts: (string | Post)[] = []
  let cursor = 0
  const urls = /(?:^|[\s([<{"'“])((?:https?:\/\/|www\.)[^\s<>"'“”]+)/gi
  for (const match of text.matchAll(urls)) {
    const original = match[1].replace(/[.,!?;:)\]}>…]+$/, '')
    const post = postFromUrl(/^www\./i.test(original) ? 'https://' + original : original)
    if (!post) continue
    const start = match.index + match[0].length - match[1].length
    if (start > cursor) parts.push(text.slice(cursor, start))
    parts.push(post)
    cursor = start + original.length
  }
  if (cursor < text.length) parts.push(text.slice(cursor))
  for (const url of links) {
    const post = postFromUrl(url)
    if (post && !parts.some((part) => typeof part !== 'string' && part.url === post.url)) {
      if (parts.length) parts.push(' ')
      parts.push(post)
    }
  }
  return parts
}
