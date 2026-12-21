import { readLivePosts } from './livePosts.ts'
import { readLiveChats, showChat } from './liveChats.ts'
import type { Entry, Library } from './data.ts'

export const addresses = {
  instagram: 'https://www.instagram.com/',
  x: 'https://x.com/home',
  youtube: 'https://www.youtube.com/playlist?list=WL',
  whatsapp: 'https://web.whatsapp.com/',
}
export type Platform = keyof typeof addresses
export const timelines = ['instagram', 'x', 'youtube'] as const
export type ChatRow = ReturnType<typeof readLiveChats>[number]
type LivePost = ReturnType<typeof readLivePosts>[number]
export type SourceState = {
  tab?: number
  status: 'closed' | 'unavailable' | 'empty' | 'ready'
  count: number
}
export type LiveState = {
  sources: Partial<Record<Platform, SourceState>>
  library: Library
  chats: ChatRow[]
  checked: number
}

export function matches(site: Platform, input: string) {
  if (!URL.canParse(input)) return false
  const page = new URL(input)
  if (page.origin !== new URL(addresses[site]).origin) return false
  if (site === 'youtube')
    return page.pathname === '/playlist' && page.searchParams.get('list') === 'WL'
  if (site === 'x') return page.pathname === '/' || page.pathname === '/home'
  return page.pathname === '/'
}

async function findTab(site: Platform) {
  const tabs = await chrome.tabs.query({ url: new URL(addresses[site]).origin + '/*' })
  return tabs
    .filter((t) => t.url && !t.incognito && matches(site, t.url))
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0]
}

async function focus(tab: chrome.tabs.Tab) {
  await chrome.tabs.update(tab.id!, { active: true })
  await chrome.windows.update(tab.windowId, { focused: true })
}

export async function openSource(site: Platform, chat?: { name: string; tab: number }) {
  const selected = chat
    ? await chrome.tabs.get(chat.tab).catch(() => undefined)
    : await findTab(site)
  if (!selected?.url || !matches(site, selected.url)) {
    if (chat) return false
    await chrome.tabs.create({ url: addresses[site] })
    return true
  }
  let opened = true
  if (chat && site === 'whatsapp') {
    const [response] = await chrome.scripting.executeScript({
      target: { tabId: selected.id! },
      func: showChat,
      args: [chat.name],
    })
    opened = !!response?.result
  }
  await focus(selected)
  return opened
}

export function toLibrary(posts: LivePost[]): Library {
  const entries = new Map<string, Entry>()
  const names = new Map<string, string>()
  for (const post of posts) {
    if (entries.has(post.url)) continue
    const channel = post.author ? post.source + '/' + post.author : undefined
    if (channel && post.author) names.set(channel, post.author)
    entries.set(post.url, { ...post, channel })
  }
  return {
    entries: [...entries.values()],
    channels: [...names].map(([id, name]) => ({ id, name })),
    chats: [],
  }
}

// A site can close or navigate during a scan. Never keep its stale data on failure.
async function scan(site: Platform, state: LiveState) {
  const source: SourceState = { status: 'closed', count: 0 }
  state.sources[site] = source
  try {
    const tab = await findTab(site)
    if (tab?.id === undefined) return []
    source.tab = tab.id
    if (tab.discarded) {
      source.status = 'unavailable'
      return []
    }
    const target = { tabId: tab.id }
    let posts: LivePost[] = []
    if (site === 'whatsapp') {
      const [answer] = await chrome.scripting.executeScript({ target, func: readLiveChats })
      state.chats = answer?.result ?? []
      source.count = state.chats.length
    } else {
      const [answer] = await chrome.scripting.executeScript({ target, func: readLivePosts })
      posts = (answer?.result ?? []).filter((p) => p.source === site)
      source.count = posts.length
    }
    source.status = source.count ? 'ready' : 'empty'
    return posts
  } catch {
    source.status = 'unavailable'
    return []
  }
}

export async function collect(inbox: boolean): Promise<LiveState> {
  const state: LiveState = { sources: {}, library: toLibrary([]), chats: [], checked: 0 }
  if (inbox) await scan('whatsapp', state)
  else
    state.library = toLibrary(
      (await Promise.all(timelines.map((site) => scan(site, state)))).flat(),
    )
  state.checked = Date.now()
  return state
}
