import { useCallback, useEffect, useEffectEvent, useState, useMemo, useRef } from 'react'
import { identity, type Identity } from './people'
import { connectorBuild, messengers, type ChatRow, type LiveState } from './live'
import type { ChatSite } from './direct'
import { ConnectorRefusal, personal, scanLocal, indexChats } from './personal'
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
  type Scan = { site: ChatSite; tab: number; rows: ChatRow[] }
  const [scanned, setScanned] = useState<Scan[]>([])
  const scanInProgress = useRef(false)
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
  const searchable = messengers.filter(
    (site) =>
      state?.sources[site]?.status === 'ready' &&
      (state.build === connectorBuild ||
        state.build === '0.6.0' ||
        (site === 'whatsapp' && state.build === '0.5.0')),
  )
  async function moreChats() {
    if (!inbox || scanInProgress.current || snapshot || document.hidden) return
    scanInProgress.current = true
    scanningNow(true)
    try {
      const scans = await Promise.all(
        searchable.map(async (site): Promise<Scan | undefined> => {
          const tab = state?.sources[site]?.tab
          if (tab == null) return
          const rows = await indexChats(site, tab).catch(() => null)
          if (!rows?.length) return
          return { site, tab, rows }
        }),
      )
      const good = scans.filter((s): s is Scan => !!s)
      if (!good.length) throw Error()
      setScanned((old) => [...old.filter((s) => !good.some((g) => g.site === s.site)), ...good])
      return searchable.map((site, i) => ({ site, count: scans[i]?.rows.length }))
    } finally {
      scanInProgress.current = false
      scanningNow(false)
      refresh()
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
      // A regular read mid-scan sees a temporary slice of the source sidebar.
      // The explicit scan schedules a fresh read after restoring the list.
      if (inbox && scanInProgress.current) return
      let next: LiveState | undefined
      let problem: Error | undefined
      try {
        next = await scanLocal(inbox)
      } catch (error) {
        problem = error instanceof Error ? error : Error('Could not check Chrome tabs.')
      }
      if (!active || ticket !== generation || document.hidden || (inbox && scanInProgress.current))
        return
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
    const indexed = scanned.flatMap(({ site, tab, rows }) =>
      current?.sources[site]?.tab === tab && current.sources[site]?.status === 'ready' ? rows : [],
    )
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
        searchable,
        scanning,
        moreChats,
        historyIssue,
        reloadHistory,
        historyCount: history.length,
        forgetHistory: () => {
          setHistory([])
          setScanned([])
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
          setScanned([])
          setSnapshot(undefined)
          remember([])
          keep(undefined)
        },
      }
    : undefined
}
