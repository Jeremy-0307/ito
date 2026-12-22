import { scanDirectList } from './directIndex.ts'
import { readLivePosts } from './livePosts.ts'
import { readLiveChats, showChat, scanChatList } from './liveChats.ts'
import { sendInThread, type DraftOptions, type SendStatus } from './send.ts'
import {
  directList,
  selectedThread,
  type ChatSite,
  type ChatTarget,
  type ChatRow,
} from './direct.ts'
import type { Entry, Library } from './data.ts'

export const addresses = {
  instagram: 'https://www.instagram.com/',
  x: 'https://x.com/home',
  youtube: 'https://www.youtube.com/playlist?list=WL',
  whatsapp: 'https://web.whatsapp.com/',
}
export const inboxes = {
  whatsapp: addresses.whatsapp,
  instagram: 'https://www.instagram.com/direct/inbox/',
  x: 'https://x.com/i/chat',
}
export const messengers = ['whatsapp', 'instagram', 'x'] as const
export type Platform = keyof typeof addresses
export const timelines = ['instagram', 'x', 'youtube'] as const
export type { ChatRow }
export type ReplyProof = { anchor: string } | { threadKey: string }
export const connectorBuild = '0.7.1'
type LivePost = ReturnType<typeof readLivePosts>[number]
export type SourceState = {
  tab?: number
  activePath?: string
  status: 'closed' | 'unavailable' | 'empty' | 'ready'
  count: number
}
export type LiveState = {
  sources: Partial<Record<Platform, SourceState>>
  library: Library
  chats: ChatRow[]
  checked: number
  version?: number
  build?: string
}

export function matches(site: Platform, input: string, inbox = false) {
  if (!URL.canParse(input)) return false
  const page = new URL(input)
  if (page.username || page.password || page.origin !== new URL(addresses[site]).origin)
    return false
  if (inbox) {
    if (site === 'instagram') return /^\/direct\/(?:inbox|t\/[\w-]+)\/?$/.test(page.pathname)
    if (site === 'x') return /^\/i\/chat(?:\/[\w:-]+)?\/?$/.test(page.pathname)
    return site === 'whatsapp' && page.pathname === '/'
  }
  if (site === 'youtube')
    return page.pathname === '/playlist' && page.searchParams.get('list') === 'WL'
  if (site === 'x') return page.pathname === '/' || page.pathname === '/home'
  return page.pathname === '/'
}
async function findTab(site: Platform, windowId?: number, inbox = false) {
  const tabs = await chrome.tabs.query({
    url: new URL(addresses[site]).origin + '/*',
    ...(windowId !== undefined ? { windowId } : {}),
  })
  return tabs
    .filter(
      (t) =>
        (windowId === undefined || t.windowId === windowId) &&
        t.url &&
        !t.incognito &&
        matches(site, t.url, inbox),
    )
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0]
}
// A single explicit click can prepare the missing source tabs without
// taking focus away from Ito or navigating the user's current pages.
export async function prepare(inbox: boolean, windowId: number) {
  const sites = inbox ? messengers : timelines
  for (const site of sites) {
    if (await findTab(site, windowId, inbox)) continue
    const url = inbox ? inboxes[site as ChatSite] : addresses[site]
    await chrome.tabs.create({ url, windowId, active: false })
  }
  return true
}
async function focus(tab: chrome.tabs.Tab) {
  await chrome.tabs.update(tab.id!, { active: true })
  await chrome.windows.update(tab.windowId, { focused: true })
}
async function checkedTab(site: ChatSite, chat: ChatTarget, windowId?: number) {
  const tab = await chrome.tabs.get(chat.tab).catch(() => undefined)
  if (
    !tab?.url ||
    tab.incognito ||
    tab.discarded ||
    (windowId !== undefined && tab.windowId !== windowId) ||
    !matches(site, tab.url, true)
  )
    return
  return tab
}
// Never select a conversation on the send path. A stale tab must stop the
// operation before anything is typed. The injected function also checks the
// rendered recipient immediately before insertion and again before the click.
const sending = new Set<number>()
export async function reply(
  site: ChatSite,
  chat: ChatTarget,
  windowId: number,
  proof: ReplyProof,
  text: string | null,
  options: DraftOptions,
): Promise<SendStatus> {
  if (sending.has(chat.tab)) return 'unavailable'
  if (text !== null) sending.add(chat.tab)
  try {
    const tab = await checkedTab(site, chat, windowId)
    if (!tab || tab.active) return 'wrong-chat'
    if ('threadKey' in proof && new URL(tab.url!).pathname.replace(/\/$/, '') !== proof.threadKey)
      return 'wrong-chat'
    const [answer] = await chrome.scripting.executeScript({
      target: { tabId: chat.tab },
      func: sendInThread,
      args: [
        site,
        { name: chat.name, ...(chat.path && { path: chat.path }), ...proof },
        text,
        options,
      ],
    })
    return answer?.result ?? (text === null ? 'unavailable' : 'unconfirmed')
  } finally {
    if (text !== null) sending.delete(chat.tab)
  }
}
async function selectChat(site: ChatSite, chat: ChatTarget) {
  const target = { tabId: chat.tab }
  if (site === 'whatsapp') {
    const [answer] = await chrome.scripting.executeScript({
      target,
      func: showChat,
      args: [chat.name],
    })
    return !!answer?.result
  }
  const [answer] = await chrome.scripting.executeScript({
    target,
    func: directList,
    args: [site, { name: chat.name, path: chat.path }],
  })
  return !!answer?.result?.opened
}
export async function indexWhatsApp(tab: number, windowId: number, name?: string) {
  const chat = { tab, name: name || '' }
  if (!(await checkedTab('whatsapp', chat, windowId))) return null
  const [reply] = await chrome.scripting.executeScript({
    target: { tabId: tab },
    func: scanChatList,
    args: name ? [name] : [],
  })
  if (!(await checkedTab('whatsapp', chat, windowId))) return null
  return reply?.result?.map((row) => ({ ...row, site: 'whatsapp' as const })) ?? null
}

export async function indexChats(
  site: ChatSite,
  tab: number,
  windowId: number,
  wanted?: ChatTarget,
) {
  if (site === 'whatsapp') return indexWhatsApp(tab, windowId, wanted?.name)
  const target = { tab, name: wanted?.name ?? '' }
  if (!(await checkedTab(site, target, windowId))) return null
  const [reply] = await chrome.scripting.executeScript({
    target: { tabId: tab },
    func: scanDirectList,
    args: wanted
      ? [site, { name: wanted.name, ...(wanted.path ? { path: wanted.path } : {}) }]
      : [site],
  })
  if (!(await checkedTab(site, target, windowId))) return null
  return reply?.result?.map((row) => ({ ...row, site })) ?? null
}

export async function thread(
  site: ChatSite,
  chat: ChatTarget,
  windowId: number,
  select: boolean,
  indexed = false,
) {
  if (!(await checkedTab(site, chat, windowId))) return null
  if (indexed && select) {
    const found = await indexChats(site, chat.tab, windowId, chat)
    if (
      found?.filter((row) => row.name === chat.name && (site !== 'x' || row.path === chat.path))
        .length !== 1
    )
      return null
  }
  if (select && !(await selectChat(site, chat))) return null
  // Rendering or navigating a DM can take more than one browser frame.
  for (let n = 0; n < (select ? 9 : 1); n++) {
    if (select) await new Promise((resolve) => setTimeout(resolve, n ? 400 : 250))
    if (!(await checkedTab(site, chat, windowId))) return null
    const [reply] = await chrome.scripting.executeScript({
      target: { tabId: chat.tab },
      func: selectedThread,
      args: [site, { name: chat.name, path: chat.path }],
    })
    if (reply?.result?.length || n === 8 || !select) return reply?.result ?? null
  }
  return null
}
export async function olderThread(
  site: ChatSite,
  chat: ChatTarget,
  windowId: number,
  page: {
    before?: string
    threadKey?: string
    loaded?: number
  },
) {
  if (!(await checkedTab(site, chat, windowId))) return null
  const [reply] = await chrome.scripting.executeScript({
    target: { tabId: chat.tab },
    func: selectedThread,
    args: [
      site,
      { name: chat.name, ...(chat.path ? { path: chat.path } : {}), older: true, ...page },
    ],
  })
  if (!(await checkedTab(site, chat, windowId))) return null
  return reply?.result ?? null
}

export async function openSource(
  site: Platform,
  chat?: ChatTarget,
  windowId?: number,
  inbox = site === 'whatsapp',
) {
  if (inbox && site === 'youtube') return false
  if (chat) {
    if (!inbox || site === 'youtube') return false
    const tab = await checkedTab(site, chat, windowId)
    if (!tab) return false
    // The user may have navigated away since the last refresh. Only focus the
    // exact verified conversation, even if another tab for this site exists.
    const [current] = await chrome.scripting.executeScript({
      target: { tabId: chat.tab },
      func: selectedThread,
      args: [site, { name: chat.name, path: chat.path }],
    })
    if (!Array.isArray(current?.result)) return false
    await focus(tab)
    return true
  }
  const tab = await findTab(site, windowId, inbox)
  if (tab) await focus(tab)
  else
    await chrome.tabs.create({
      url: inbox ? inboxes[site as ChatSite] : addresses[site],
      ...(windowId !== undefined ? { windowId } : {}),
    })
  return true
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

async function scan(site: Platform, inbox: boolean, windowId?: number) {
  const source: SourceState = { status: 'closed', count: 0 }
  let posts: LivePost[] = []
  let chats: ChatRow[] = []
  try {
    const tab = await findTab(site, windowId, inbox)
    if (tab?.id !== undefined) {
      source.tab = tab.id
      if (tab.discarded) throw Error('Discarded tab')
      const target = { tabId: tab.id }
      if (site === 'whatsapp') {
        const [reply] = await chrome.scripting.executeScript({ target, func: readLiveChats })
        chats = (reply?.result ?? []).map((row) => ({ ...row, site }))
      } else if (inbox && site !== 'youtube') {
        const [reply] = await chrome.scripting.executeScript({
          target,
          func: directList,
          args: [site],
        })
        chats = (reply?.result?.rows ?? []).map((row) => ({ ...row, site }))
        const path = new URL(tab.url!).pathname.replace(/\/$/, '')
        if (
          (site === 'instagram' && /^\/direct\/t\/[\w-]+$/.test(path)) ||
          (site === 'x' && /^\/i\/chat\/[\w:-]+$/.test(path))
        )
          source.activePath = path
      } else {
        const [reply] = await chrome.scripting.executeScript({ target, func: readLivePosts })
        posts = (reply?.result ?? []).filter((p) => p.source === site)
      }
      source.count = inbox ? chats.length : posts.length
      source.status = source.count ? 'ready' : 'empty'
    }
  } catch {
    source.status = 'unavailable'
  }
  return { site, source, posts, chats }
}
export async function collect(inbox: boolean, windowId?: number): Promise<LiveState> {
  const sites = inbox ? messengers : timelines
  const rows = await Promise.all(sites.map((s) => scan(s, inbox, windowId)))
  return {
    version: 4,
    build: connectorBuild,
    checked: Date.now(),
    library: toLibrary(rows.flatMap((r) => r.posts)),
    chats: rows.flatMap((r) => r.chats),
    sources: Object.fromEntries(rows.map((r) => [r.site, r.source])),
  }
}
