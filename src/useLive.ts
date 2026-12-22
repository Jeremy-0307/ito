import { useCallback, useEffect, useEffectEvent, useState, useMemo } from 'react'
import { identity, type Identity } from './people'
import type { ChatRow, LiveState } from './live'
import { ConnectorRefusal, personal, scanLocal, indexWhatsApp } from './personal'
import { listHistory } from './localHistory'
import { inboxDirectory } from './inboxDirectory'
import { parseSnapshot } from './snapshot'

// Chrome can keep the original document URL as the external message sender
// after a hash-only navigation. Reopen the requested document once on refusal.
const loadedInbox = location.hash === '#messages'
export function useLive(inbox: boolean, chatId = '') {
  const [contacts, remember] = useState<Identity[]>([])
  const [feed, keep] = useState<LiveState['library']>()
  const [state, setState] = useState<LiveState>()
  const [history, setHistory] = useState<ChatRow[]>([])
  const [scanned, setScanned] = useState<{ tab: number; rows: ChatRow[] }>()
  const [scanning, scanningNow] = useState(false)
  const [visible, show] = useState(!document.hidden)
  const [historyIssue, warn] = useState(false)
  const [snapshot, setSnapshot] = useState<ReturnType<typeof parseSnapshot>>()
  const [issue, setIssue] = useState<Error>()
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((n) => n + 1), [])
  const reloadHistory = useCallback(() => {
    void listHistory()
      .then(setHistory)
      .catch(() => warn(true))
  }, [])
  useEffect(() => {
    if (personal && inbox && visible) reloadHistory()
  }, [inbox, visible, reloadHistory])
  async function moreChats() {
    const tab = state?.sources.whatsapp?.tab
    if (!inbox || tab == null || scanning || snapshot) return
    scanningNow(true)
    try {
      const rows = await indexWhatsApp(tab)
      if (!rows?.length) throw Error()
      setScanned({ tab, rows })
      refresh()
      return rows.length
    } finally {
      scanningNow(false)
    }
  }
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
      show(!document.hidden)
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
  const current = state && !!state.sources.whatsapp === inbox ? state : undefined
  const backup = inbox ? snapshot?.inbox : snapshot?.feed
  const directory = useMemo(() => {
    if (!visible || !inbox) return []
    if (snapshot) return snapshot.inbox.chats
    const indexed = scanned && scanned.tab === current?.sources.whatsapp?.tab ? scanned.rows : []
    return inboxDirectory(current?.chats ?? [], indexed, history)
  }, [current, snapshot, history, visible, inbox, scanned])
  const known = useMemo(
    () =>
      inbox ? directory.map(identity) : snapshot ? snapshot.inbox.chats.map(identity) : contacts,
    [inbox, directory, snapshot, contacts],
  )
  return personal
    ? {
        state: current ?? backup,
        inbox,
        feed: inbox ? (feed ?? snapshot?.feed.library) : undefined,
        contacts: known,
        directory,
        scanning,
        moreChats,
        historyIssue,
        reloadHistory,
        historyCount: history.length,
        forgetHistory: () => {
          setHistory([])
          setScanned(undefined)
        },
        refresh,
        personal,
        offline: !!issue,
        issue: issue?.message,
        paused: issue instanceof ConnectorRefusal,
        snapshot: !!backup,
        load: (text: string) => setSnapshot(parseSnapshot(text)),
        clear: () => {
          setHistory([])
          setScanned(undefined)
          setSnapshot(undefined)
          remember([])
          keep(undefined)
        },
      }
    : undefined
}
