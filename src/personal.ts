import type { ChatSite, ChatTarget, ChatRow, Line } from './direct'
import { connectorId } from './connectorId'
import type { LiveState, Platform, ReplyProof } from './live'
import type { SendStatus } from './send'

export const personal = import.meta.env.PROD && location.origin === 'http://127.0.0.1:4197'

export class ConnectorRefusal extends Error {
  constructor() {
    super('Ito is waiting for the active tab. Switch to Ito in your regular Chrome window.')
  }
}

function requestConnector<T>(request: object): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!personal || !globalThis.chrome?.runtime?.sendMessage)
      return reject(
        Error(
          'This page has no Chrome messaging access. Enable Ito Connector in this profile, then reload Ito.',
        ),
      )
    const indexing = 'indexed' in request && request.indexed
    const timeout = window.setTimeout(
      () => reject(Error('Ito Connector took too long. Retry with Ito in front.')),
      indexing ? 14000 : 8000,
    )
    chrome.runtime.sendMessage(connectorId, request, (reply) => {
      window.clearTimeout(timeout)
      const issue = chrome.runtime.lastError
      if (issue) {
        const missing = /receiving end does not exist/i.test(issue.message ?? '')
        return reject(
          Error(
            missing
              ? 'Chrome could not find Ito Connector in this profile. Check that the enabled extension is Ito Connector.'
              : 'Chrome closed the connection before Ito received a reply. Reload the connector and retry.',
          ),
        )
      }
      if (reply?.ok !== true && reply?.ok !== false)
        return reject(
          Error(
            'Chrome returned no response from Ito Connector. Check that the extension is enabled.',
          ),
        )
      if (reply.ok !== true) return reject(new ConnectorRefusal())
      resolve(reply.value)
    })
  })
}

export const scanLocal = (inbox: boolean) => requestConnector<LiveState>({ action: 'read', inbox })
export const openLocal = (site: Platform, chat?: ChatTarget) =>
  requestConnector<boolean>({ action: 'open', site, chat })

export const checkComposer = (
  site: ChatSite,
  chat: ChatTarget,
  proof: ReplyProof,
  candidate?: string,
) => requestConnector<SendStatus>({ action: 'check-composer', site, chat, ...proof, candidate })

export const sendText = (
  site: ChatSite,
  chat: ChatTarget,
  proof: ReplyProof,
  text: string,
  resume: boolean,
) =>
  requestConnector<SendStatus>({
    action: 'send-text',
    site,
    chat,
    ...proof,
    text,
    ...(resume && { resume }),
  })

export const readThread = (site: ChatSite, chat: ChatTarget, select: boolean, indexed = false) =>
  requestConnector<Line[] | null>({
    action: select ? 'thread' : 'refresh-thread',
    site,
    chat,
    ...(indexed ? { indexed } : {}),
  })

export const indexChats = (site: ChatSite, tab: number) =>
  requestConnector<ChatRow[] | null>(
    site === 'whatsapp' ? { action: 'index-whatsapp', tab } : { action: 'index-chats', site, tab },
  )

export const olderThread = (
  site: ChatSite,
  chat: ChatTarget,
  loaded: number,
  threadKey?: string,
  before?: string,
) =>
  requestConnector<Line[] | null>({
    action: 'older-thread',
    site,
    chat,
    loaded,
    ...(threadKey && site !== 'whatsapp' ? { threadKey } : {}),
    ...(before ? { before } : {}),
  })

export const prepareLocal = (inbox: boolean) =>
  requestConnector<boolean>({ action: 'prepare', inbox })
