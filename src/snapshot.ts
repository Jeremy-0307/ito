import { addresses, timelines, toLibrary, type ChatRow, type LiveState } from './live.ts'

type Post = Parameters<typeof toLibrary>[0][number]
type Site = (typeof timelines)[number]
const clean = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '')

function media(raw: unknown, site: Site, avatar = false) {
  if (typeof raw !== 'string' || raw.length > 8192 || !URL.canParse(raw)) return
  const url = new URL(raw)
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return
  if (site === 'instagram' && /\.(?:cdninstagram\.com|fbcdn\.net)$/.test(url.hostname))
    return url.href
  if (
    site === 'x' &&
    url.hostname === 'pbs.twimg.com' &&
    (avatar
      ? url.pathname.startsWith('/profile_images/')
      : /^\/(?:media|ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb)\//.test(
          url.pathname,
        ))
  )
    return url.href
}

function post(site: Site, row: Record<string, unknown>): Post | undefined {
  if (!row || row.source !== site || typeof row.url !== 'string' || !URL.canParse(row.url)) return
  const url = new URL(row.url)
  if (url.origin !== new URL(addresses[site]).origin || url.username || url.password) return
  const title = clean(row.title, 3000)
  if (!title) return
  const author = clean(row.author, 160) || undefined
  if (site === 'youtube') {
    const video = url.searchParams.get('v')
    if (!video || !/^[\w-]{11}$/.test(video) || url.pathname !== '/watch') return
    return { source: site, url: url.origin + '/watch?v=' + video, video, title, author }
  }
  if (
    site === 'instagram'
      ? !/^\/(?:p|reel)\/[\w-]+\/$/.test(url.pathname)
      : !/^\/\w+\/status\/\d+$/.test(url.pathname)
  )
    return
  const item: Post = { source: site, url: url.origin + url.pathname, title, author }
  item.image = media(row.image, site)
  item.avatar = media(row.avatar, site, true)
  item.stamp = clean(row.stamp, 22)
  item.reel = row.reel === true
  const count = (value: unknown) => {
    const number = clean(value, 20)
    return /^[\d.,]+(?:\s?[KMB]| mil)?$/i.test(number) ? number : undefined
  }
  item.likes = count(row.likes)
  item.replies = count(row.replies)
  return item
}

// Local snapshots are opt-in, limited to the current page and discarded on reload.
export function parseSnapshot(text: string) {
  if (text.length > 2000000) throw Error('Too large')
  const input = JSON.parse(text)
  const time = Date.now()
  const state = (): LiveState => ({ sources: {}, library: toLibrary([]), chats: [], checked: time })
  const feed = state()
  const inbox = state()
  const rows: Post[] = []
  for (const site of timelines) {
    const raw = input[site]
    if (!Array.isArray(raw)) continue
    const posts = raw
      .slice(0, 50)
      .map((row) => post(site, row))
      .filter((p): p is Post => !!p)
    rows.push(...posts)
    const count = new Set(posts.map((p) => p.url)).size
    if (count) feed.sources[site] = { status: 'ready', count }
  }
  feed.library = toLibrary(rows)
  for (const site of ['whatsapp', 'instagram', 'x'] as const) {
    const batch = site === 'whatsapp' ? input.whatsapp : input[site + 'Chats']
    if (!Array.isArray(batch)) continue
    const before = inbox.chats.length
    for (const data of batch.slice(0, 100)) {
      const name = clean(data?.name, 512)
      if (!name) continue
      const row: ChatRow = {
        site,
        name,
        avatar:
          site === 'whatsapp'
            ? typeof data.avatar === 'string' &&
              /^https:\/\/[\w.-]+\.cdn\.whatsapp\.net\//.test(data.avatar)
              ? data.avatar
              : undefined
            : media(data.avatar, site, true),
        path:
          site === 'x' && typeof data.path === 'string' && /^\/i\/chat\/[\w:-]+\/?$/.test(data.path)
            ? data.path
            : undefined,
        preview: clean(data.preview, 240).split('\n')[0],
        time: clean(data.time, 30),
        unread: data.unread === true,
      }
      if (Array.isArray(data.messages))
        row.messages = data.messages.slice(-100).flatMap((m: Record<string, unknown>) => {
          const text = clean(m?.text, 10000)
          return text
            ? [
                {
                  text,
                  outgoing: m.outgoing === true,
                  time: clean(m.time, 64),
                  author: clean(m.author, 160),
                },
              ]
            : []
        })
      inbox.chats.push(row)
    }
    const count = inbox.chats.length - before
    if (count) inbox.sources[site] = { status: 'ready', count }
  }
  if (!feed.library.entries.length && !inbox.chats.length) throw Error('No supported rows')
  return { feed, inbox }
}
