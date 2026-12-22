import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  Plus,
  MessageCircle,
  Send,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react'
import { useApp } from './state'
import { Action, Avatar, Brand, Find } from './ui'
import { normalized } from './data'
import { readThread, openLocal } from './personal'
import { identity } from './people'
import { ConnectionStatus, LiveSources, labels } from './LivePanel'
import { LinkAccounts } from './LinkAccounts'
import { MessageText } from './PostViewer'
import { postFromUrl } from './embeds'
import type { ChatRow, Line } from './direct'
import {
  conversations,
  timeline,
  messageGroups,
  type Conversation,
  type Part,
} from './conversations'

type Result = Line[] | null
function Reader({
  row,
  tab,
  report,
}: {
  row: ChatRow
  tab: number
  report: (id: string, result: Result) => void
}) {
  const { site = 'whatsapp', name, path } = row
  const id = identity(row).id
  useEffect(() => {
    let stopped = false
    let timer: number
    async function read(first: boolean) {
      if (stopped || document.hidden) return
      const target = { tab, name, path }
      try {
        // WhatsApp changes its active row's tabindex. Read an already-open
        // thread directly instead of clicking the contact a second time.
        let lines = await readThread(site, target, false)
        if (first && lines === null && !stopped && !document.hidden)
          lines = await readThread(site, target, true)
        if (stopped || document.hidden) return
        report(id, Array.isArray(lines) ? lines : null)
        timer = window.setTimeout(() => void read(false), 5000)
      } catch {
        if (!stopped) report(id, null)
      }
    }
    void read(true)
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [id, tab, site, name, path, report])
  return null
}

type Drafts = Record<string, string>
function Thread({
  chat,
  drafts,
  write,
}: {
  chat: Conversation
  drafts: Drafts
  write: (drafts: Drafts) => void
}) {
  const { selectChat, chatId, people, notify, open, live } = useApp()
  const { rows, name } = chat
  const unavailable = chat.accounts.filter(
    (a) => a.dm && !rows.some((r) => identity(r).id === a.id),
  )
  const [responses, set] = useState<Record<string, Result>>({})
  const [retry, again] = useState<Record<string, number>>({})
  const [to, choose] = useState(chatId)
  const [adding, add] = useState(false)
  const recipient = rows.find((r) => identity(r).id === to) ?? chat.latest
  const recipientId = identity(recipient).id
  const draft = drafts[recipientId] ?? ''
  const person = people.find((p) => p.id === chat.id)
  const list = useRef<HTMLDivElement>(null)
  const tabFor = (r: ChatRow) => live?.state?.sources[r.site || 'whatsapp']?.tab
  const tab = tabFor(recipient)
  const site = recipient.site || 'whatsapp'
  const label = labels[site]
  const report = useCallback(
    (id: string, result: Result) => set((prev) => ({ ...prev, [id]: result })),
    [],
  )
  const pending = rows.filter(
    (r) => tabFor(r) !== undefined && responses[identity(r).id] === undefined,
  )
  const failed = rows.filter((r) => responses[identity(r).id] === null)
  const lines = timeline(
    rows.map((row) => {
      const messages = tabFor(row) === undefined ? row.messages : responses[identity(row).id]
      if (messages?.length) return messages.map((line): Part => ({ line, row }))
      if (!row.preview || pending.includes(row)) return []
      return [{ row, preview: true, line: { text: row.preview, time: row.time, outgoing: false } }]
    }),
  )
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [lines.length, lines.at(-1)?.line.text])
  async function review(copy: boolean) {
    if (tab === undefined) return
    if (!Array.isArray(responses[recipientId])) {
      notify('Wait for Ito to verify this chat before replying.')
      return
    }
    if (copy)
      try {
        await navigator.clipboard.writeText(draft)
      } catch {
        notify('Could not copy. Select your draft and copy it manually.')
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
        return source === undefined ? null : (
          <Reader row={row} tab={source} key={id + ':' + (retry[id] ?? 0)} report={report} />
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
          <Action label={'Open conversation in ' + label} onClick={() => void review(false)}>
            <ArrowUpRight />
          </Action>
        )}
        {person && <LinkAccounts compact person={person} />}
      </header>
      {failed.map((r) => {
        const id = identity(r).id
        return (
          <div className="row thread-issue" key={id}>
            <Brand source={r.site} />
            <small>
              {r.site === 'whatsapp' && !live?.state?.build
                ? 'Reload Ito Connector in Chrome to enable WhatsApp chat switching.'
                : 'Couldn’t verify this chat. Select it in ' + labels[r.site] + ' and retry.'}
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
      <div className="conversation" ref={list}>
        {pending.length > 0 && (
          <p className="empty">
            Opening {pending.map((r) => labels[r.site || 'whatsapp']).join(' · ')}…
          </p>
        )}
        {live?.snapshot && <div className="dateline">Snapshot</div>}
        {!pending.length && !lines.length && !failed.length && (
          <p className="empty">
            No text loaded. Open the original conversation to see media and older messages.
          </p>
        )}
        {messageGroups(lines).map(({ line, row, preview, divider, marker, time }, i) => (
          <Fragment key={identity(row).id + ':' + i}>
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
              {line.image && (
                <img
                  className="shared-image"
                  src={line.image}
                  referrerPolicy="no-referrer"
                  alt="Shared post"
                  onError={(e) => {
                    e.currentTarget.hidden = true
                  }}
                />
              )}
              {line.text || line.links?.length ? (
                <MessageText text={line.text} links={line.links} />
              ) : null}
            </div>
          </Fragment>
        ))}
      </div>
      {tab !== undefined ? (
        <div className="compose">
          {adding && (
            <form
              className="attach-link"
              onSubmit={(e) => {
                e.preventDefault()
                const post = postFromUrl(String(new FormData(e.currentTarget).get('post')))
                if (!post) return notify('Paste a direct Instagram, X or YouTube link.')
                write({
                  ...drafts,
                  [recipientId]: [draft.trimEnd(), post.url].filter(Boolean).join(' '),
                })
                add(false)
              }}
            >
              <input
                type="url"
                aria-label="Post URL"
                name="post"
                placeholder="Paste a post link"
                autoFocus
                required
              />
              <button className="quiet" type="submit">
                Add to draft
              </button>
            </form>
          )}
          <div className="row">
            <Action
              label={adding ? 'Cancel adding link' : 'Add a post link'}
              onClick={() => add(!adding)}
              extra="add-post"
            >
              <Plus />
            </Action>
            <textarea
              rows={1}
              aria-label="Reply draft"
              placeholder={'Message ' + name + '…'}
              value={draft}
              onChange={(e) => write({ ...drafts, [recipientId]: e.target.value })}
            />
            {rows.length + unavailable.length > 1 ? (
              <label className="destinations" title={'Reply via ' + label}>
                <Brand source={site} />
                <ChevronDown />
                <select
                  aria-label="Reply via"
                  value={recipientId}
                  onChange={(event) => choose(event.target.value)}
                >
                  {rows.map((r) => (
                    <option key={identity(r).id} value={identity(r).id}>
                      {labels[r.site || 'whatsapp']}
                    </option>
                  ))}
                  {unavailable.map((a) => (
                    <option key={a.id} disabled>
                      {labels[a.site]} · Show in source inbox
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <Brand source={site} />
            )}
            <Action
              label={draft.trim() ? 'Copy draft and open ' + label : 'Reply in ' + label}
              onClick={() => void review(!!draft.trim())}
            >
              <Send />
            </Action>
          </div>
          {draft.trim() && <small>Copy your draft, then paste and send in {label}.</small>}
        </div>
      ) : (
        <div className="row preview-note">
          <small>Snapshot only. Connect for updates and replies.</small>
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
  useEffect(() => {
    function hide() {
      if (document.hidden && !live?.snapshot) selectChat('')
    }
    document.addEventListener('visibilitychange', hide)
    return () => document.removeEventListener('visibilitychange', hide)
  }, [selectChat, live?.snapshot])
  const rows = state?.chats ?? []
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
                if (g !== current) selectChat(identity(row).id)
              }}
            >
              <Avatar name={g.name} src={g.avatar} />
              <span className="copy grow">
                <span className="row">
                  <span className="name">{g.name}</span>
                  <span className="grow" />
                  <small>{row.time}</small>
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
            JSON.stringify(
              current.rows.map((r) => [identity(r).id, state?.sources[r.site]?.tab]).sort(),
            )
          }
          chat={current}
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
