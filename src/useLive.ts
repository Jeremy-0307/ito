import { useCallback, useEffect, useState, useMemo } from 'react'
import { identity, type Identity } from './people'
import type { LiveState } from './live'
import { personal, scanLocal } from './personal'
import { parseSnapshot } from './snapshot'

export function useLive(inbox: boolean) {
  const [contacts, remember] = useState<Identity[]>([])
  const [feed, keep] = useState<LiveState['library']>()
  const [state, setState] = useState<LiveState>()
  const [snapshot, setSnapshot] = useState<ReturnType<typeof parseSnapshot>>()
  const [offline, setOffline] = useState(false)
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((n) => n + 1), [])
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
      try {
        next = await scanLocal(inbox)
      } catch {
        // Keep imports usable without a connector.
      }
      if (!active || ticket !== generation || document.hidden) return
      setOffline(!next)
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
  }, [inbox, revision])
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
        offline,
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
