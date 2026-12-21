import { useState } from 'react'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { addresses, timelines, type Platform } from './live'
import { openLocal } from './personal'
import { useApp } from './state'
import { normalized } from './data'
import { Action, Avatar, Brand, Find } from './ui'

const labels = {
  instagram: 'Instagram',
  x: 'Twitter (X)',
  youtube: 'Watch Later',
  whatsapp: 'WhatsApp Web',
}
const errors = {
  closed: 'Open tab',
  empty: 'Check tab',
  unavailable: 'Check access',
}

export function Shortcuts() {
  return (
    <div className="row shortcuts">
      {([...timelines, 'whatsapp'] as const).map((site) => (
        <a
          key={site}
          className="icon"
          aria-label={'Open ' + labels[site]}
          title={'Open ' + labels[site]}
          href={addresses[site]}
          target="_blank"
          rel="noreferrer"
        >
          <Brand source={site} />
        </a>
      ))}
    </div>
  )
}

export function LiveSources({ inbox = false, settings = false }) {
  const { live, open, notify } = useApp()
  if (!live) return null
  const sites: readonly Platform[] = inbox ? ['whatsapp'] : timelines
  const updated = live.state?.checked
  const time =
    updated && new Date(updated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const connected = !live.offline && !!updated && !live.snapshot
  async function select(site: Platform) {
    if (!connected) {
      window.open(addresses[site], '_blank', 'noopener,noreferrer')
      return
    }
    try {
      await openLocal(site)
      live?.refresh()
    } catch {
      notify('Could not reach the source tab.')
    }
  }
  return (
    <div className="live-panel">
      <div className="row check-time">
        <small>
          {live.snapshot
            ? 'Snapshot · ' + time
            : connected
              ? 'Live · ' + time
              : live.offline
                ? 'Connector offline'
                : 'Checking tabs…'}
        </small>
        <span className="grow" />
        <Action
          label="Check tabs now"
          onClick={() => {
            live.refresh()
            if (live.offline)
              notify('Automatic refresh needs Ito Connector. Reload Ito after installation.')
          }}
        >
          <RefreshCw />
        </Action>
      </div>
      {sites.map((site) => {
        const status = live.state?.sources[site]
        return (
          <button
            key={site}
            className="row source-row"
            aria-label={'Open ' + labels[site]}
            onClick={() => void select(site)}
          >
            <Brand source={site} />
            {labels[site]}
            <span className="grow" />
            <small className={'source-' + status?.status}>
              {status?.status === 'ready'
                ? status.count +
                  (inbox ? ' chat' : site === 'youtube' ? ' video' : ' post') +
                  (status.count === 1 ? '' : 's')
                : status
                  ? errors[status.status]
                  : 'Open'}
            </small>
            <ArrowUpRight />
          </button>
        )
      })}
      {!inbox && (
        <a className="row source-row" href="#messages">
          <Brand source="whatsapp" />
          WhatsApp
          <span className="grow" />
          <small>Inbox</small>
          <ArrowUpRight />
        </a>
      )}
      <small>
        {connected
          ? inbox
            ? 'Open a chat in WhatsApp to read or reply.'
            : 'Keep the source tabs open in this window. Ito checks every 15 seconds.'
          : live.snapshot
            ? 'This copy lasts until you reload. Enable Ito Connector for live updates.'
            : 'Use Ito Connector for updates from this Chrome window.'}
      </small>
      {live.personal && settings && !connected && (
        <div className="row">
          <button className="quiet" onClick={() => open('snapshot')}>
            Load tab snapshot
          </button>
          {live.snapshot && (
            <button
              className="quiet"
              onClick={() => {
                live.clear()
                open(null)
              }}
            >
              Discard snapshot
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function LiveEmpty() {
  const { live, open } = useApp()
  return (
    <div className="welcome">
      {live?.personal && <h1>Connect your accounts</h1>}
      <LiveSources />
      {live?.personal && (
        <button className="quiet" onClick={() => open('import')}>
          Import library
        </button>
      )}
    </div>
  )
}

export function LiveInbox() {
  const { live, notify, stored, open: openSheet } = useApp()
  const [query, setQuery] = useState('')
  const state = live?.state
  const tab = state?.sources.whatsapp?.tab
  const rows = state?.chats ?? []
  const filtered = rows.filter((c) =>
    normalized(c.name + ' ' + c.preview).includes(normalized(query)),
  )
  async function open(name: string) {
    if (tab === undefined) {
      window.open(addresses.whatsapp, '_blank', 'noopener,noreferrer')
      return
    }
    try {
      const opened = await openLocal('whatsapp', { name, tab })
      if (!opened) notify('Choose the conversation in WhatsApp. The list changed or names match.')
    } catch {
      notify('Open WhatsApp Web and check access again.')
    }
  }
  return (
    <div className="live-inbox">
      <LiveSources inbox />
      {live?.personal && (
        <div className="row archives">
          {stored.chats.length > 0 && (
            <a className="quiet" href="#messages/archive">
              Saved chats
            </a>
          )}
          <button className="quiet" onClick={() => openSheet('chat')}>
            Import conversation
          </button>
        </div>
      )}
      {rows.length > 0 && <Find hint="Search visible chats" value={query} change={setQuery} />}
      {filtered.map(({ name, time, preview, unread }, index) => (
        <button key={name + index} className="row contact" onClick={() => void open(name)}>
          <Avatar name={name} />
          <span className="copy">
            <span className="row">
              <span className="name">{name}</span>
              <span className="grow" />
              <small>{time}</small>
            </span>
            <small>{preview}</small>
          </span>
          {live?.snapshot && <ArrowUpRight />}
          {unread && <span className="unread" aria-label="Unread" role="img" />}
        </button>
      ))}
      {rows.length > 0 && !filtered.length && <p className="empty">No matching chats.</p>}
    </div>
  )
}
