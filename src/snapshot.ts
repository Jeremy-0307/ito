import { addresses, timelines, toLibrary, type ChatRow, type LiveState } from './live.ts'

type Post = Parameters<typeof toLibrary>[0][number]
type Site = (typeof timelines)[number]
const clean = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '')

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
  if (typeof row.image === 'string' && row.image.length < 8192 && URL.canParse(row.image)) {
    const img = new URL(row.image)
    if (
      img.protocol === 'https:' &&
      !img.port &&
      !img.username &&
      !img.password &&
      (site === 'instagram'
        ? /\.(?:cdninstagram\.com|fbcdn\.net)$/.test(img.hostname)
        : img.hostname === 'pbs.twimg.com' && img.pathname.startsWith('/media/'))
    )
      item.image = img.href
  }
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
  if (Array.isArray(input.whatsapp)) {
    for (const data of input.whatsapp.slice(0, 100)) {
      const name = clean(data?.name, 512)
      if (!name) continue
      const row: ChatRow = {
        name,
        preview: clean(data.preview, 240).split('\n')[0],
        time: clean(data.time, 30),
        unread: data.unread === true,
      }
      inbox.chats.push(row)
    }
    if (inbox.chats.length) inbox.sources.whatsapp = { status: 'ready', count: inbox.chats.length }
  }
  if (!feed.library.entries.length && !inbox.chats.length) throw Error('No supported rows')
  return { feed, inbox }
}
