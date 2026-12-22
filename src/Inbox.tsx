import {
  Fragment,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { ArrowLeft, ArrowUpRight, MessageCircle, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { useApp } from './state'
import { Action, Avatar, Brand, Find } from './ui'
import { normalized } from './data'
import { readThread, openLocal, olderThread } from './personal'
import { loadHistory, saveHistory, mergeHistory } from './localHistory'
import { identity } from './people'
import { findEarlier } from './earlier'
import { ConnectionStatus, LiveSources, MoreChats, labels } from './LivePanel'
import { LinkAccounts } from './LinkAccounts'
import { MessageText } from './PostViewer'
import { ChatPhotos } from './ChatPhotos'
import { Composer, type Drafts, type DraftWriter } from './Composer'
import type { ReplyProof } from './live'
import type { ChatRow, ChatSite, Line } from './direct'
import {
  conversations,
  timeline,
  messageGroups,
  type Conversation,
  type Part,
} from './conversations'

type Result = Line[] | null
// Only use an ID or path observed on the open page, never a cached message
// that happened to be in the merged timeline.
function replyProof(site: ChatSite, current: Line[]): ReplyProof | undefined {
  if (site === 'whatsapp') {
    const anchor = current.findLast((m) => m.id && m.text)?.id ?? current.findLast((m) => m.id)?.id
    return anchor ? { anchor } : undefined
  }
  const threadKey = current[0]?.threadKey
  if (threadKey && current.every((m) => m.threadKey === threadKey)) return { threadKey }
}

function Reader({
  row,
  tab,
  report,
  previous,
  paging,
  attempted,
  retry,
}: {
  attempted: Set<string>
  retry: number
  row: ChatRow
  previous?: Line[]
  paging: boolean
  tab?: number
  report: (id: string, result: Result, proof?: ReplyProof) => void
}) {
  const { site = 'whatsapp', name, path } = row
  const id = identity(row).id
  const { live, notify } = useApp()
  const refreshDirectory = live?.reloadHistory
  const save = useEffectEvent(async (lines: Line[]) => {
    try {
      return await saveHistory(row, lines, 'refresh', previous)
    } catch {
      notify('Could not save this window. Showing the current messages only.')
      return lines
    }
  })
  const indexed = useEffectEvent(() => !!row.indexed)
  const busy = useEffectEvent(() => paging || !!live?.scanning)
  const local = row.cached && row.threadKey
  useEffect(() => {
    let stopped = false
    let timer: number
    const key = JSON.stringify([tab, id, retry])
    if (local) {
      void loadHistory({ name, site, path, threadKey: local, preview: '', time: '', unread: false })
        .then((saved) => {
          if (!stopped) report(id, saved)
        })
        .catch(() => {
          if (!stopped) report(id, null)
        })
      return () => {
        stopped = true
      }
    }
    if (tab === undefined) return
    const target = { tab, name, path }
    let last = ''
    async function read(first: boolean) {
      if (stopped || document.hidden) return
      try {
        // An in-progress scan or backfill can temporarily replace the source
        // rows. Let that action commit first, then refresh the stable page.
        if (!first && busy()) return
        // WhatsApp changes its active row's tabindex. Read an already-open
        // thread directly instead of clicking the contact a second time.
        let lines = await readThread(site, target, false)
        if (first && !stopped && !document.hidden && !attempted.has(key)) {
          attempted.add(key)
          if (lines === null) lines = await readThread(site, target, true, indexed())
        }
        if (stopped || document.hidden || (!first && busy())) return
        if (!Array.isArray(lines)) {
          last = ''
          report(id, null)
        } else {
          const stamp = JSON.stringify(lines)
          if (stamp !== last) {
            const result = await save(lines)
            if (stopped || document.hidden) return
            last = stamp
            report(id, result, replyProof(site, lines))
            if (path || result.some((line) => line.threadKey)) refreshDirectory?.()
          }
        }
      } catch {
        last = ''
        if (!stopped && !document.hidden) report(id, null)
      } finally {
        if (!stopped && !document.hidden) timer = window.setTimeout(() => void read(false), 5000)
      }
    }
    void read(true)
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [id, tab, site, name, path, report, attempted, retry, local, refreshDirectory])
  return null
}

type Response = { lines: Line[]; verified: boolean; proof?: ReplyProof }
function Thread({
  chat,
  attempted,
  drafts,
  write,
}: {
  chat: Conversation
  attempted: Set<string>
  drafts: Drafts
  write: DraftWriter
}) {
  const { selectChat, people, notify, open, live } = useApp()
  const { rows, name } = chat
  const unavailable = chat.accounts.filter(
    (a) => a.dm && !rows.some((r) => identity(r).id === a.id),
  )
  const [responses, set] = useState<Record<string, Response>>({})
  const [retry, again] = useState<Record<string, number>>({})
  const preferred = chat.accounts[0].replyVia
  const [to, choose] = useState(() => {
    const route = preferred && rows.find((r) => r.site === preferred)
    return identity(route || chat.latest).id
  })
  const [sent, refresh] = useState<Record<string, number>>({})
  const recipient =
    rows.find((r) => !r.cached && identity(r).id === to) ??
    rows.find((r) => !r.cached) ??
    chat.latest
  const recipientId = identity(recipient).id
  const person = people.find((p) => p.id === chat.id)
  const list = useRef<HTMLDivElement>(null)
  const tabFor = (r: ChatRow) =>
    r.cached ? undefined : live?.state?.sources[r.site || 'whatsapp']?.tab
  const tab = tabFor(recipient)
  const site = recipient.site || 'whatsapp'
  const label = labels[site]
  const report = useCallback((id: string, result: Result, proof?: ReplyProof) => {
    set((prev) => ({
      ...prev,
      [id]: {
        lines: result?.length ? result : (prev[id]?.lines ?? []),
        verified: result !== null,
        proof,
      },
    }))
  }, [])
  const pending = rows.filter(
    (r) => (r.cached || tabFor(r) !== undefined) && responses[identity(r).id] === undefined,
  )
  const failed = rows.filter((r) => responses[identity(r).id]?.verified === false)
  const lines = timeline(
    rows.map((row) => {
      const messages =
        !row.cached && tabFor(row) === undefined ? row.messages : responses[identity(row).id]?.lines
      if (messages?.length) return messages.map((line): Part => ({ line, row }))
      if (!row.preview || pending.includes(row)) return []
      return [{ row, preview: true, line: { text: row.preview, time: row.time, outgoing: false } }]
    }),
  )
  const [loading, setLoading] = useState(false)
  const [hint, setHint] = useState('')
  const sourceKey = (row: ChatRow) =>
    responses[identity(row).id]?.lines[0]?.threadKey ?? live?.state?.sources[row.site]?.activePath
  const pageable = rows.filter((row) => {
    const response = responses[identity(row).id]
    if (!response?.verified || tabFor(row) === undefined || !live?.searchable.includes(row.site))
      return false
    return row.site === 'whatsapp' ? !!response.lines.length : !!sourceKey(row)
  })
  useEffect(() => setHint(''), [lines.length])
  const position = useRef<{ height: number; top: number } | null>(null)
  const bottom = useRef(true)
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )
  async function earlier(sources: ChatRow[]) {
    const view = list.current
    if (!sources.length || !view || loading || position.current) return
    position.current = { height: view.scrollHeight, top: view.scrollTop }
    bottom.current = false
    setLoading(true)
    setHint('')
    const active = () => alive.current && !document.hidden
    async function readPage(row: ChatRow) {
      const id = identity(row).id
      const tab = tabFor(row)
      const previous = responses[id].lines
      const label = labels[row.site]
      const threadKey = sourceKey(row)
      if (tab === undefined) return
      if (previous.length >= 2500) return label + ' reached the local history limit.'
      const target = { tab, name: row.name, ...(row.path ? { path: row.path } : {}) }
      try {
        const page = await findEarlier(
          previous,
          (before) => olderThread(row.site, target, previous.length, threadKey, before),
          active,
        )
        if (!active()) return
        if (!page) return 'Select again to continue through saved ' + label + ' messages.'
        if (!page.length) return 'No earlier messages loaded from ' + label + '.'
        if (row.site !== 'whatsapp' && page.some((m) => m.threadKey !== threadKey)) throw Error()
        const saved = await saveHistory(row, page, 'earlier', previous)
        if (!active()) return
        const result = saved.some((m) => m.threadKey)
          ? saved
          : mergeHistory(previous, page, 'earlier')
        report(id, result, replyProof(row.site, page))
        if (result.length <= previous.length) return 'No additional messages from ' + label + '.'
      } catch {
        return 'Couldn’t verify the earlier messages in ' + label + '. Check the source chat.'
      }
    }
    try {
      const notes = await Promise.all(sources.map(readPage))
      if (active()) {
        live?.reloadHistory()
        setHint(notes.filter(Boolean).join(' '))
      }
    } finally {
      if (alive.current) setLoading(false)
    }
  }
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    if (position.current) {
      if (!loading) {
        el.scrollTop = position.current.top + el.scrollHeight - position.current.height
        position.current = null
      }
    } else if (bottom.current) el.scrollTop = el.scrollHeight
  }, [lines.length, lines.at(-1)?.line.text, loading])
  async function review() {
    if (tab === undefined) return
    if (!responses[recipientId]?.verified) {
      notify('Wait for Ito to verify this chat before replying.')
      return
    }
    const target = { name: recipient.name, path: recipient.path, tab }
    const opened = await openLocal(site, target).catch(() => false)
    if (!opened) notify('Could not verify this chat. Check the source tab.')
  }
  return (
    <div className="thread">
      {rows.map((row) => {
        const source = tabFor(row),
          id = identity(row).id
        return source === undefined && !row.cached ? null : (
          <Reader
            row={row}
            previous={responses[id]?.lines}
            paging={loading}
            tab={source}
            key={id + ':' + (sent[id] ?? 0)}
            report={report}
            attempted={attempted}
            retry={retry[id] ?? 0}
          />
        )
      })}
      <header className="row">
        <button className="back" aria-label="Back to chats" onClick={() => selectChat('')}>
          <ArrowLeft />
        </button>
        <Avatar name={name} src={chat.avatar || person?.avatar} />
        <div className="copy grow">
          <h2>{name}</h2>
        </div>
        {tab !== undefined && (
          <Action label={'Open conversation in ' + label} onClick={() => void review()}>
            <ArrowUpRight />
          </Action>
        )}
        {person && <LinkAccounts compact person={person} />}
      </header>
      {unavailable.map((a) => (
        <div key={a.id} className="row thread-issue">
          <Brand source={a.site} />
          <small>
            Show {a.name} in the {labels[a.site]} chat list to load messages.
          </small>
          <button
            className="quiet"
            onClick={() => void openLocal(a.site).catch(() => notify('Could not open this inbox.'))}
          >
            Open inbox
            <ArrowUpRight />
          </button>
        </div>
      ))}
      {failed.map((r) => {
        const id = identity(r).id
        return (
          <div className="row thread-issue" key={id}>
            <Brand source={r.site || 'whatsapp'} />
            <small>
              {!!responses[id]?.lines.length && 'Showing the last verified messages. '}
              {r.cached
                ? 'Couldn’t read this saved conversation.'
                : (r.site || 'whatsapp') === 'whatsapp' && !live?.state?.build
                  ? 'Reload Ito Connector in Chrome to enable WhatsApp chat switching.'
                  : 'Couldn’t verify this chat. Select it in ' +
                    labels[r.site || 'whatsapp'] +
                    ' and retry.'}
            </small>
            <button
              className="quiet"
              onClick={() => again((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }))}
            >
              <RefreshCw />
              Retry
            </button>
          </div>
        )
      })}
      <div
        className="conversation"
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget
          bottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
        }}
      >
        {!!pageable.length && (
          <div className="history-control">
            <div className="history-actions">
              <button
                className="quiet"
                disabled={loading}
                onClick={() => void earlier(pageable)}
                title={
                  pageable.length === 1
                    ? 'Load earlier messages from ' + labels[pageable[0].site]
                    : 'Load earlier messages from all linked chats'
                }
              >
                {pageable.length === 1 && <Brand source={pageable[0].site} />}
                {loading ? 'Loading…' : 'Earlier messages'}
              </button>
              {pageable.length > 1 &&
                pageable.map((r) => (
                  <button
                    key={identity(r).id}
                    className="quiet history-source"
                    disabled={loading}
                    title={'Load earlier messages from ' + labels[r.site]}
                    aria-label={'Load earlier messages from ' + labels[r.site]}
                    onClick={() => void earlier([r])}
                  >
                    <Brand source={r.site} />
                  </button>
                ))}
            </div>
            {hint && <small role="status">{hint}</small>}
          </div>
        )}
        {rows.some((r) => r.cached) && (
          <div className="dateline">
            Saved locally ·{' '}
            {rows
              .filter((r) => r.cached)
              .map((r) => labels[r.site])
              .join(' · ')}
          </div>
        )}
        {pending.length > 0 && (
          <p className="empty">
            Opening {pending.map((r) => labels[r.site || 'whatsapp']).join(' · ')}…
          </p>
        )}
        {live?.snapshot && <div className="dateline">Snapshot</div>}
        {!pending.length && !lines.length && !failed.length && (
          <p className="empty">
            No messages loaded. Check the source chat or try earlier messages.
          </p>
        )}
        {messageGroups(lines).map(({ line, row, preview, divider, marker, time }, i) => (
          <Fragment key={identity(row).id + ':' + (line.id ?? i)}>
            {divider && <div className="dateline">{divider}</div>}
            <div
              title={[labels[row.site || 'whatsapp'], line.author, line.time]
                .filter(Boolean)
                .join(' · ')}
              className={'bubble ' + (preview ? 'preview' : line.outgoing ? 'sent' : 'received')}
            >
              {marker && (
                <small className="row">
                  <Brand source={row.site || 'whatsapp'} />
                  {[preview ? 'Latest preview' : '', time].filter(Boolean).join(' · ')}
                </small>
              )}
              {line.image || line.images?.length ? (
                <ChatPhotos
                  line={line}
                  site={row.site}
                  loaded={() => {
                    const el = list.current
                    if (el && bottom.current && !position.current) el.scrollTop = el.scrollHeight
                  }}
                />
              ) : null}
              {line.text || line.links?.length ? (
                <MessageText text={line.text} links={line.links} />
              ) : null}
            </div>
          </Fragment>
        ))}
      </div>
      {tab !== undefined ? (
        <Composer
          key={recipientId}
          recipient={recipient}
          tab={tab}
          name={name}
          rows={rows}
          unavailable={unavailable}
          choose={choose}
          proof={responses[recipientId]?.proof}
          threadKey={responses[recipientId]?.lines[0]?.threadKey}
          drafts={drafts}
          write={write}
          busy={loading || !!live?.scanning}
          refresh={(id) => {
            bottom.current = true
            refresh((old) => ({ ...old, [id]: (old[id] ?? 0) + 1 }))
          }}
        />
      ) : (
        <div className="row preview-note">
          <small>
            {recipient.cached
              ? 'Saved locally. Open the live chat for updates and replies.'
              : 'Snapshot only. Connect for updates and replies.'}
          </small>
          <button className="quiet" onClick={() => open('accounts')}>
            Accounts
          </button>
        </div>
      )}
    </div>
  )
}

export function LiveInbox() {
  const { live, stored, open, chatId, selectChat, prefs } = useApp()
  const [drafts, write] = useState<Drafts>({})
  const [query, search] = useState('')
  const state = live?.state
  // Returning from a source tab restores the selection. Only a user choice
  // can switch the source again, even if Chrome remounts the readers.
  const [attempted] = useState(() => new Set<string>())
  const rows = live?.directory ?? []
  const groups = conversations(rows, prefs.groups)
  const filtered = groups.filter((g) =>
    normalized(
      [
        g.name,
        ...g.accounts.map((a) => a.name),
        ...g.rows.flatMap((r) => [r.name, r.preview, r.site]),
      ].join(' '),
    ).includes(normalized(query)),
  )
  const matching = groups.find((g) => g.accounts.some((a) => a.id === chatId))
  const current = matching && !matching.ambiguous ? matching : undefined
  return (
    <div className={'directory live-inbox ' + (chatId ? 'detail' : '')}>
      <aside>
        <div className="row">
          <Find hint="Search chats" value={query} change={search} />
          <Action label="Inbox accounts" onClick={() => open('accounts')}>
            <SlidersHorizontal />
          </Action>
        </div>
        {filtered.map((g) => {
          const row = g.latest
          return (
            <button
              key={g.id}
              className="contact"
              aria-current={g === current ? 'true' : undefined}
              onClick={() => {
                if (g !== current) {
                  attempted.clear()
                  selectChat(identity(row).id)
                }
              }}
            >
              <Avatar name={g.name} src={g.avatar} />
              <span className="copy grow">
                <span className="row">
                  <span className="name">{g.name}</span>
                  <span className="grow" />
                  <small>{row.cached ? 'Saved' : row.time}</small>
                </span>
                <small className="row">
                  <Brand source={row.site || 'whatsapp'} />
                  <span>{row.preview}</span>
                  {g.rows.some((r) => r.unread) && (
                    <i className="unread" aria-label="Unread" role="img" />
                  )}
                </small>
              </span>
            </button>
          )
        })}
        {!rows.length ? (
          <LiveSources inbox />
        ) : !filtered.length ? (
          <p className="empty">No matching chats.</p>
        ) : null}
        {!!rows.length && <MoreChats />}
        {!!rows.length && <ConnectionStatus />}
        <div className="row archives">
          {!!stored.chats.length && (
            <a className="quiet" href="#messages/archive">
              Saved chats
            </a>
          )}
          <button className="quiet" onClick={() => open('chat')}>
            Import conversation
          </button>
        </div>
      </aside>
      {current ? (
        <Thread
          key={
            chatId +
            ':' +
            (current.accounts[0].replyVia || '') +
            JSON.stringify(
              current.rows
                .map((r) => [
                  identity(r).id,
                  r.cached ? r.threadKey : state?.sources[r.site || 'whatsapp']?.tab,
                ])
                .sort(),
            )
          }
          chat={current}
          attempted={attempted}
          drafts={drafts}
          write={write}
        />
      ) : (
        <div className="thread-welcome">
          {chatId && (
            <button className="back" onClick={() => selectChat('')}>
              <ArrowLeft />
              Back
            </button>
          )}
          <MessageCircle />
          <h2>
            {chatId
              ? matching
                ? 'Multiple chats match this name'
                : 'Conversation unavailable'
              : rows.length
                ? 'Choose a conversation'
                : 'Connect your inboxes'}
          </h2>
          <small>
            {chatId
              ? 'Check the conversation list in the source tab.'
              : rows.length
                ? live?.snapshot
                  ? 'These are snapshots of your open tabs.'
                  : 'Opening a conversation can mark its linked chats read.'
                : 'Keep WhatsApp, Instagram Direct and X Chat open in this Chrome window.'}
          </small>
          <button className="quiet" onClick={() => open('accounts')}>
            Manage accounts
          </button>
        </div>
      )}
    </div>
  )
}
