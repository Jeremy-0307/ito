import Papa from 'papaparse'
import type { Source } from './balance.ts'

export type Entry = {
  url: string
  source: Source
  title: string
  author?: string
  image?: string
  avatar?: string
  likes?: string
  replies?: string
  stamp?: string
  reel?: boolean
  video?: string
  channel?: string
  duration?: number
  date?: string
  tags?: string[]
  description?: string
  restricted?: boolean
}
export type Channel = { id: string; name: string }
export type Chat = { name: string; messages: { author: string; date: string; text: string }[] }
export type Library = {
  entries: Entry[]
  channels: Channel[]
  chats: Chat[]
}
export const empty: Library = { entries: [], channels: [], chats: [] }
export const names = { instagram: 'Instagram', youtube: 'YouTube', reddit: 'Reddit', x: 'X' }
const hosts = {
  youtube: ['youtube.com', 'youtu.be'],
  instagram: ['instagram.com'],
  reddit: ['reddit.com', 'redd.it'],
  x: ['x.com', 'twitter.com'],
}
const validVideo = /^[\w-]{11}$/
const videoUrl = (id: string) => 'https://www.youtube.com/watch?v=' + id

export function link(input: string, title: string): Entry | undefined {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port)
    return
  const source = (Object.keys(hosts) as Source[]).find((s) =>
    hosts[s].some((host) => url.hostname === host || url.hostname.endsWith('.' + host)),
  )
  if (!source) return
  url.protocol = 'https:'
  for (const key of [...url.searchParams.keys()]) {
    if (key.startsWith('utm_') || ['si', 'igsh', 'feature'].includes(key))
      url.searchParams.delete(key)
  }
  const parts = url.pathname.split('/')
  const video =
    source === 'youtube' &&
    (url.searchParams.get('v') ||
      (url.hostname === 'youtu.be'
        ? parts[1]
        : ['shorts', 'live', 'embed'].includes(parts[1])
          ? parts[2]
          : ''))
  if (video && validVideo.test(video))
    return { url: videoUrl(video), source, title: title.trim() || videoUrl(video), video }
  return { url: url.href, source, title: title.trim() || url.href }
}

const clean = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
function asTags(value: unknown): string[] {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return []
    }
  }
  return Array.isArray(value) ? value.map(clean).filter(Boolean) : []
}

export function parseLibrary(text: string): Library {
  const input = text.replace(/^\uFEFF/, '').trim()
  const records = input.startsWith('[')
    ? JSON.parse(input)
    : Papa.parse(input, { header: true, skipEmptyLines: 'greedy' }).data
  if (!Array.isArray(records)) throw Error('Expected a list of videos or channels.')
  const entries: Entry[] = []
  const channels: Channel[] = []
  for (const row of records) {
    if (!row || typeof row !== 'object') continue
    const video = clean(row.video_id ?? row['Video ID'])
    const channel = clean(row.channel_id) || undefined
    if (validVideo.test(video)) {
      const date = clean(row.published_date)
      const seconds = Number(row.duration_seconds)
      entries.push({
        video,
        channel,
        source: 'youtube',
        url: videoUrl(video),
        title: clean(row.title) || videoUrl(video),
        description: clean(row.description).slice(0, 360),
        tags: asTags(row.tags),
        duration: Number.isFinite(seconds) && seconds > 0 ? seconds : undefined,
        date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined,
        restricted: !!row.availability && !['public', 'unlisted'].includes(row.availability),
      })
    } else if (channel && clean(row.channel)) {
      channels.push({ id: channel, name: clean(row.channel) })
    } else if (row.url) {
      const entry = link(clean(row.url), clean(row.title))
      if (entry) entries.push(entry)
    }
  }
  if (!entries.length && !channels.length)
    throw Error('No supported links or channels in this file.')
  return { entries, channels, chats: [] }
}

// WhatsApp text exports vary by locale. Keep the original dates, never infer a timezone.
const messageLine =
  /^\[?(\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?\s*m\.?)?)\]?\s+(?:-\s+)?([^:]{1,120}):\s?(.*)$/i
export function parseChat(text: string, name: string): Chat {
  const messages: Chat['messages'] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/[\u200e\u200f\uFEFF]/g, '')
    const match = line.match(messageLine)
    if (match) messages.push({ date: match[1], author: match[2].trim(), text: match[3] })
    else if (messages.length && !/^\[?\d+[/.\-]\d+[/.\-]\d+/.test(line))
      messages[messages.length - 1].text += '\n' + line
  }
  if (!messages.length)
    throw Error('No dated WhatsApp messages found. Choose an exported text file without media.')
  return {
    name:
      name.replace(/\.txt$/i, '').replace(/^WhatsApp Chat (with |– )/i, '') || messages[0].author,
    messages,
  }
}

export function merge(current: Library, incoming: Library): Library {
  function combine<T>(old: T[], added: T[], key: (item: T) => string) {
    const result = new Map<string, T>()
    for (const item of [...added, ...old]) {
      const id = key(item)
      if (!result.has(id)) result.set(id, item)
    }
    return [...result.values()]
  }
  return {
    entries: combine(current.entries, incoming.entries, (e) => e.url),
    channels: combine(current.channels, incoming.channels, (c) => c.id),
    chats: combine(current.chats, incoming.chats, (c) => c.name),
  }
}

export function normalized(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

export function clock(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds % 60)]
    .slice(seconds < 3600 ? 1 : 0)
    .map((n, i) => (i ? String(n).padStart(2, '0') : n))
    .join(':')
}
