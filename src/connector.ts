import {
  addresses,
  collect,
  openSource,
  thread,
  olderThread,
  indexChats,
  prepare,
  reply,
  type Platform,
} from './live.ts'

const home = 'http://127.0.0.1:4197/'
type Command = {
  action?: unknown
  site?: unknown
  inbox?: unknown
  before?: unknown
  loaded?: unknown
  threadKey?: unknown
  anchor?: unknown
  text?: unknown
  candidate?: unknown
  resume?: unknown
  tab?: unknown
  indexed?: unknown
  chat?: { name?: unknown; tab?: unknown; path?: unknown }
}

async function dispatch(request: Command, sender: chrome.runtime.MessageSender) {
  const tab = sender.tab
  if (
    !tab?.active ||
    tab.incognito ||
    !Number.isInteger(tab.windowId) ||
    sender.frameId !== 0 ||
    !sender.url ||
    !URL.canParse(sender.url)
  )
    throw Error('Invalid sender')
  const url = new URL(sender.url)
  if (
    url.origin !== new URL(home).origin ||
    url.pathname !== '/' ||
    url.username ||
    url.password ||
    (sender.origin && sender.origin !== url.origin)
  )
    throw Error('Wrong origin')

  const inbox = url.hash === '#messages'
  if (request.action === 'prepare' && request.inbox === inbox) return prepare(inbox, tab.windowId)
  if (request.action === 'read' && request.inbox === inbox) return collect(inbox, tab.windowId)
  if (
    (request.action === 'index-whatsapp' || request.action === 'index-chats') &&
    inbox &&
    typeof request.tab === 'number' &&
    Number.isInteger(request.tab)
  ) {
    const site = request.action === 'index-whatsapp' ? 'whatsapp' : request.site
    if (site !== 'whatsapp' && site !== 'instagram' && site !== 'x') throw Error('Invalid inbox')
    return indexChats(site, request.tab, tab.windowId)
  }

  if (
    typeof request.action !== 'string' ||
    !['open', 'thread', 'refresh-thread', 'older-thread', 'check-composer', 'send-text'].includes(
      request.action,
    ) ||
    typeof request.site !== 'string' ||
    !Object.hasOwn(addresses, request.site)
  )
    throw Error('Invalid command')
  const site = request.site as Platform
  if (inbox ? site === 'youtube' : site === 'whatsapp') throw Error('Invalid page')
  if (request.chat !== undefined) {
    const { name, tab: source, path } = request.chat
    if (
      !inbox ||
      site === 'youtube' ||
      (site === 'x' && (typeof path !== 'string' || !/^\/i\/chat\/[\w:-]+\/?$/.test(path))) ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 512 ||
      typeof source !== 'number' ||
      !Number.isInteger(source)
    )
      throw Error('Invalid conversation')
    const target = {
      name,
      tab: source,
      ...(site === 'x' && typeof path === 'string' ? { path } : {}),
    }
    if (request.action === 'check-composer' || request.action === 'send-text') {
      const { anchor, threadKey, text, candidate, resume } = request
      const probe = request.action === 'check-composer'
      const valid = (value: unknown) =>
        typeof value === 'string' &&
        value.trim().length > 0 &&
        value.length <= 4000 &&
        !value.includes('\0')
      if (
        probe
          ? text !== undefined ||
            resume !== undefined ||
            (candidate !== undefined && !valid(candidate))
          : !valid(text) || candidate !== undefined || (resume !== undefined && resume !== true)
      )
        throw Error('Invalid reply')
      const options = typeof candidate === 'string' ? { candidate } : { resume: resume === true }
      const body = typeof text === 'string' ? text : null
      if (site === 'whatsapp') {
        if (
          typeof anchor !== 'string' ||
          !anchor.trim() ||
          anchor.length > 512 ||
          threadKey !== undefined
        )
          throw Error('Missing message identifier')
        return reply(site, target, tab.windowId, { anchor }, body, options)
      }
      if (
        anchor !== undefined ||
        typeof threadKey !== 'string' ||
        threadKey.length > 512 ||
        (site === 'instagram'
          ? !/^\/direct\/t\/[\w-]+$/.test(threadKey)
          : threadKey !== target.path?.replace(/\/$/, ''))
      )
        throw Error('Invalid reply thread')
      return reply(site, target, tab.windowId, { threadKey }, body, options)
    }
    if (request.action === 'older-thread') {
      const { before, loaded, threadKey } = request
      if (
        (before !== undefined &&
          (typeof before !== 'string' || !before.trim() || before.length > 512)) ||
        (loaded !== undefined &&
          (typeof loaded !== 'number' ||
            !Number.isInteger(loaded) ||
            loaded < 0 ||
            loaded > 2500)) ||
        (site !== 'whatsapp' &&
          (typeof threadKey !== 'string' ||
            threadKey.length > 512 ||
            (site === 'instagram'
              ? !/^\/direct\/t\/[\w-]+$/.test(threadKey)
              : threadKey !== target.path?.replace(/\/$/, ''))))
      )
        throw Error('Invalid history request')
      return olderThread(site, target, tab.windowId, {
        ...(typeof before === 'string' ? { before } : {}),
        ...(typeof loaded === 'number' ? { loaded } : {}),
        ...(site !== 'whatsapp' && typeof threadKey === 'string' ? { threadKey } : {}),
      })
    }
    if (request.action === 'thread' || request.action === 'refresh-thread')
      return thread(
        site,
        target,
        tab.windowId,
        request.action === 'thread',
        request.indexed === true,
      )
    return openSource(site, target, tab.windowId, true)
  }
  if (request.action !== 'open') throw Error('Missing conversation')
  return openSource(site, undefined, tab.windowId, inbox)
}

chrome.runtime.onMessageExternal.addListener((request, sender, respond) => {
  dispatch(request, sender).then(
    (value) => respond({ ok: true, value }),
    () => respond({ ok: false }),
  )
  return true
})

chrome.action.onClicked.addListener((tab) => {
  if (!tab.incognito) void chrome.tabs.create({ url: home, windowId: tab.windowId })
})
