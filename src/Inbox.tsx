import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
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
import type { ChatRow, Line } from './direct'
import { messengers } from './live'

function Thread({ chat, tab }: { chat: ChatRow; tab?: number }) {
  const { selectChat, people, notify, open } = useApp()
  const { site = 'whatsapp', name, path } = chat
  const [draft, write] = useState('')
  const [state, set] = useState<'reading' | 'ready' | 'failed' | 'preview'>(
    tab === undefined ? 'preview' : 'reading',
  )
  const [lines, show] = useState<Line[]>(chat.messages ?? [])
  const [retry, again] = useState(0)
  const person = people.find((p) => p.accounts.some((a) => a.id === identity(chat).id))
  const list = useRef<HTMLDivElement>(null)
  const alternatives = person?.accounts.filter((a) => a.dm && a.id !== identity(chat).id) ?? []
  const label = labels[site]
  useEffect(() => {
    if (tab === undefined) return
    let disposed = false
    let timer: number
    async function read(select: boolean) {
      if (disposed || document.hidden || tab === undefined) return
      const loaded = await readThread(site, { tab, name, path }, select).catch(() => null)
      if (disposed || document.hidden) return
      if (!Array.isArray(loaded)) {
        show([])
        set('failed')
        return
      }
      show(loaded)
      set('ready')
      timer = window.setTimeout(() => void read(false), 5000)
    }
    set('reading')
    void read(true)
    return () => {
      disposed = true
      window.clearTimeout(timer)
    }
  }, [site, tab, name, path, retry])
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [lines.length, lines.at(-1)?.text])
  async function review(copy: boolean) {
    if (tab === undefined) return
    if (copy) {
      try {
        await navigator.clipboard.writeText(draft)
      } catch {
        notify('Could not copy. Select your draft and copy it manually.')
        return
      }
    }
    const opened = await openLocal(site, { tab, name, path }).catch(() => false)
    if (!opened) notify('Could not verify this chat. Check the source tab.')
  }
  return (
    <div className="thread">
      <header className="row">
        <button className="back" aria-label="Back to chats" onClick={() => selectChat('')}>
          <ArrowLeft />
        </button>
        <Avatar name={name} src={chat.avatar || person?.avatar} />
        <div className="copy grow">
          <h2>{name}</h2>
          <small className="row">
            <Brand source={site} />
            {label}
          </small>
        </div>
        {alternatives.map((a) => (
          <Action
            key={a.id}
            label={'Switch to ' + a.name + ' on ' + labels[a.site]}
            onClick={() => selectChat(a.id)}
          >
            <Brand source={a.site} />
          </Action>
        ))}
        {person && <LinkAccounts person={person} />}
        {tab !== undefined && (
          <Action label={'Reply in ' + label} onClick={() => void review(false)}>
            <ArrowUpRight />
          </Action>
        )}
      </header>
      <div className="conversation" ref={list}>
        {state === 'reading' && <p className="empty">Opening conversation…</p>}
        {state === 'failed' && (
          <div className="empty">
            <p>Couldn’t confirm this conversation in {label}.</p>
            <button className="secondary" onClick={() => again((n) => n + 1)}>
              <RefreshCw />
              Try again
            </button>
          </div>
        )}
        {state === 'preview' && (
          <div className="dateline">{lines.length ? 'Snapshot' : 'Latest preview'}</div>
        )}
        {state === 'ready' && !lines.length && (
          <p className="empty">No text loaded. Open {label} to see media and older messages.</p>
        )}
        {lines.length
          ? lines.map((line, i) => (
              <div key={i} className={'bubble ' + (line.outgoing ? 'sent' : 'received')}>
                {(line.time || line.author) && (
                  <small className="row">
                    {!line.outgoing && <Brand source={site} />}
                    {[line.author, line.time].filter(Boolean).join(' · ')}
                  </small>
                )}
                <p>{line.text}</p>
              </div>
            ))
          : state !== 'reading' &&
            chat.preview && (
              <div className="bubble preview">
                <small>{chat.time}</small>
                <p>{chat.preview}</p>
              </div>
            )}
      </div>
      {tab !== undefined ? (
        <div className="compose">
          <div className="row">
            <textarea
              rows={1}
              aria-label="Reply draft"
              placeholder={'Message ' + name}
              value={draft}
              onChange={(e) => write(e.target.value)}
            />
            <Brand source={site} />
            <Action
              label={draft.trim() ? 'Copy draft and open ' + label : 'Reply in ' + label}
              onClick={() => void review(!!draft.trim())}
            >
              <Send />
            </Action>
          </div>
          <small>Copy your draft, then paste and send in {label}.</small>
        </div>
      ) : (
        <div className="row preview-note">
          <small>Snapshot only. Connect {label} for updates and replies.</small>
          <button className="quiet" onClick={() => open('accounts')}>
            Accounts
          </button>
        </div>
      )}
    </div>
  )
}
export function LiveInbox() {
  const { live, stored, open, chatId, selectChat } = useApp()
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
  const sections = messengers.map((site) => rows.filter((row) => (row.site || 'whatsapp') === site))
  const sorted = Array.from({ length: Math.max(...sections.map((s) => s.length)) }, (_, i) =>
    sections.flatMap((s) => s[i] ?? []),
  ).flat()
  const filtered = sorted.filter((c) =>
    normalized(c.name + ' ' + c.preview + ' ' + (c.site || 'whatsapp')).includes(normalized(query)),
  )
  const matching = rows.filter((c) => identity(c).id === chatId)
  const current = matching.length === 1 ? matching[0] : undefined
  const tab = current ? state?.sources[current.site || 'whatsapp']?.tab : undefined
  return (
    <div className={'directory live-inbox ' + (chatId ? 'detail' : '')}>
      <aside>
        <div className="row">
          <Find hint="Search chats" value={query} change={search} />
          <Action label="Inbox accounts" onClick={() => open('accounts')}>
            <SlidersHorizontal />
          </Action>
        </div>
        {filtered.map((row, index) => {
          const id = identity(row).id
          return (
            <button
              key={id + index}
              className="contact"
              aria-current={id === chatId ? 'true' : undefined}
              onClick={() => selectChat(id)}
            >
              <Avatar name={row.name} src={row.avatar} />
              <span className="copy grow">
                <span className="row">
                  <span className="name">{row.name}</span>
                  <span className="grow" />
                  <small>{row.time}</small>
                </span>
                <small className="row">
                  <Brand source={row.site || 'whatsapp'} />
                  <span>{row.preview}</span>
                  {row.unread && <i className="unread" aria-label="Unread" role="img" />}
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
        <Thread key={chatId + ':' + tab} chat={current} tab={tab} />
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
              ? matching.length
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
                  : 'Opening a conversation can mark it read.'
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
