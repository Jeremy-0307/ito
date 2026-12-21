import { addresses, collect, openSource, type Platform } from './live.ts'

const home = 'http://127.0.0.1:4197/'
type Command = {
  action?: unknown
  site?: unknown
  inbox?: unknown
  chat?: { name?: unknown; tab?: unknown }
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
  if (request.action === 'read' && request.inbox === inbox) return collect(inbox, tab.windowId)

  if (
    request.action !== 'open' ||
    typeof request.site !== 'string' ||
    !Object.hasOwn(addresses, request.site)
  )
    throw Error('Invalid command')
  const site = request.site as Platform
  if ((site === 'whatsapp') !== inbox) throw Error('Invalid page')
  if (request.chat !== undefined) {
    const { name, tab: source } = request.chat
    if (
      !inbox ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 512 ||
      typeof source !== 'number' ||
      !Number.isInteger(source)
    )
      throw Error('Invalid conversation')
    return openSource('whatsapp', { name, tab: source }, tab.windowId)
  }
  return openSource(site, undefined, tab.windowId)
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
