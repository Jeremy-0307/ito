import { useCallback, useEffect, useEffectEvent, useState, useMemo } from 'react'
import { identity, type Identity } from './people'
import type { LiveState } from './live'
import { ConnectorRefusal, personal, scanLocal } from './personal'
import { parseSnapshot } from './snapshot'

// Chrome can keep the original document URL as the external message sender
// after a hash-only navigation. Reopen the requested document once on refusal.
const loadedInbox = location.hash === '#messages'
export function useLive(inbox: boolean, chatId = '') {
  const [contacts, remember] = useState<Identity[]>([])
  const [feed, keep] = useState<LiveState['library']>()
  const [state, setState] = useState<LiveState>()
  const [snapshot, setSnapshot] = useState<ReturnType<typeof parseSnapshot>>()
  const [issue, setIssue] = useState<Error>()
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((n) => n + 1), [])
  const reopen = useEffectEvent(() => {
    if (inbox && chatId) window.sessionStorage.setItem('ito.pendingChat', chatId)
    location.reload()
  })
  useEffect(() => {
    if (!personal) return
    let active = true
    let generation = 0
    let timeout: number
    async function sync() {
      const ticket = ++generation
      window.clearTimeout(timeout)
      if (document.hidden) {
        if (inbox) setState(undefined)
        return
      }
      let next: LiveState | undefined
      let problem: Error | undefined
      try {
        next = await scanLocal(inbox)
      } catch (error) {
        problem = error instanceof Error ? error : Error('Could not check Chrome tabs.')
      }
      if (!active || ticket !== generation || document.hidden) return
      if (
        !snapshot &&
        inbox !== loadedInbox &&
        problem instanceof ConnectorRefusal &&
        (location.hash === '#messages') === inbox
      ) {
        reopen()
        return
      }
      setIssue(problem)
      setState(next)
      if (inbox) remember((next?.chats ?? []).map(identity))
      else keep(next?.library)
      if (next) setSnapshot(undefined)
      timeout = window.setTimeout(sync, inbox ? 5000 : 15000)
    }
    void sync()
    window.addEventListener('focus', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      active = false
      window.clearTimeout(timeout)
      window.removeEventListener('focus', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [inbox, revision, snapshot])
  const known = useMemo(
    () => (snapshot ? snapshot.inbox.chats.map(identity) : contacts),
    [snapshot, contacts],
  )
  const current = state && !!state.sources.whatsapp === inbox ? state : undefined
  const backup = inbox ? snapshot?.inbox : snapshot?.feed
  return personal
    ? {
        state: current ?? backup,
        inbox,
        feed: inbox ? (feed ?? snapshot?.feed.library) : undefined,
        contacts: known,

        refresh,
        personal,
        offline: !!issue,
        issue: issue?.message,
        paused: issue instanceof ConnectorRefusal,
        snapshot: !!backup,
        load: (text: string) => setSnapshot(parseSnapshot(text)),
        clear: () => {
          setSnapshot(undefined)
          remember([])
          keep(undefined)
        },
      }
    : undefined
}
