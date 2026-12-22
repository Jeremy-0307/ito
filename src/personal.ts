import type { ChatSite, ChatTarget, Line } from './direct'
import { connectorId } from './connectorId'
import type { LiveState, Platform } from './live'

export const personal = import.meta.env.PROD && location.origin === 'http://127.0.0.1:4197'

function requestConnector<T>(request: object): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!personal || !globalThis.chrome?.runtime?.sendMessage) return reject(Error('No connector'))
    const timeout = window.setTimeout(() => reject(Error('Connector timeout')), 8000)
    chrome.runtime.sendMessage(connectorId, request, (reply) => {
      window.clearTimeout(timeout)
      if (chrome.runtime.lastError || reply?.ok !== true)
        return reject(Error('Connector unavailable'))
      resolve(reply.value)
    })
  })
}

export const scanLocal = (inbox: boolean) => requestConnector<LiveState>({ action: 'read', inbox })
export const openLocal = (site: Platform, chat?: ChatTarget) =>
  requestConnector<boolean>({ action: 'open', site, chat })

export const readThread = (site: ChatSite, chat: ChatTarget, select: boolean) =>
  requestConnector<Line[] | null>({ action: select ? 'thread' : 'refresh-thread', site, chat })

export const prepareLocal = (inbox: boolean) =>
  requestConnector<boolean>({ action: 'prepare', inbox })
