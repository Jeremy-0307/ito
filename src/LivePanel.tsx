import { useState } from 'react'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { openSource, addresses, timelines, type Platform } from './live'
import { useApp } from './state'
import { normalized } from './data'
import { Action, Avatar, Brand, Find } from './ui'

const labels = {
  instagram: 'Instagram',
  x: 'Twitter (X)',
  youtube: 'Watch Later',
  whatsapp: 'WhatsApp Web',
}
const errors = { closed: 'Open tab', empty: 'Check tab', unavailable: 'Check access' }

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

export function LiveSources({ inbox = false }: { inbox?: boolean }) {
  const { live, notify } = useApp()
  if (!live) return null
  if (!live.inExtension)
    return (
      <div className="live-panel">
        <p>Open Ito Live from Chrome’s extensions menu to read your signed-in tabs.</p>
        <Shortcuts />
      </div>
    )
  const sites: readonly Platform[] = inbox ? ['whatsapp'] : timelines
  const updated = live.state?.checked
  return (
    <div className="live-panel">
      <div className="row">
        <small>
          {updated
            ? 'Checked ' +
              new Date(updated).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })
            : 'Checking tabs…'}
        </small>
        <span className="grow" />
        <Action label="Check tabs now" onClick={live.refresh}>
          <RefreshCw />
        </Action>
      </div>
      {sites.map((site) => {
        const status = live.state?.sources[site]
        return (
          <button
            key={site}
            className="row source-row"
            onClick={() =>
              void openSource(site).catch(() => notify('Check access to ' + labels[site] + '.'))
            }
          >
            <Brand source={site} />
            {labels[site]}
            <span className="grow" />
            {status && (
              <small>
                {status.status === 'ready'
                  ? status.count + (inbox ? ' chat' : ' post') + (status.count === 1 ? '' : 's')
                  : errors[status.status]}
              </small>
            )}
            <ArrowUpRight />
          </button>
        )
      })}
      {!inbox && (
        <a className="row source-row" href="#messages">
          <Brand source="whatsapp" />
          WhatsApp
        </a>
      )}
      <small>
        {inbox
          ? 'Visible previews only. Open a chat in WhatsApp to read or reply.'
          : 'Keep the source tabs open. Ito checks loaded posts every 15 seconds while you’re here.'}
      </small>
    </div>
  )
}

export function LiveEmpty() {
  return (
    <div className="welcome">
      <LiveSources />
    </div>
  )
}

export function LiveInbox() {
  const { live, notify } = useApp()
  const [query, setQuery] = useState('')
  const state = live?.state
  const tab = state?.sources.whatsapp?.tab
  const rows = state?.chats ?? []
  const filtered = rows.filter((c) =>
    normalized(c.name + ' ' + c.preview).includes(normalized(query)),
  )
  async function open(name: string) {
    if (tab === undefined) return
    try {
      const opened = await openSource('whatsapp', { name, tab })
      if (!opened) notify('Choose the conversation in WhatsApp. The list changed or names match.')
    } catch {
      notify('Open WhatsApp Web and check access again.')
    }
  }
  return (
    <div className="live-inbox">
      <LiveSources inbox />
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
          {unread && <span className="unread" aria-label="Unread" role="img" />}
        </button>
      ))}
      {rows.length > 0 && !filtered.length && <p className="empty">No matching chats.</p>}
    </div>
  )
}
