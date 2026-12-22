import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { addresses, inboxes, messengers, timelines, type Platform } from './live'
import { openLocal, prepareLocal } from './personal'
import { useApp } from './state'

import { Action, Brand } from './ui'

export const labels = {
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
  const sites: readonly Platform[] = inbox ? messengers : timelines
  const updated = live.state?.checked
  const time =
    updated && new Date(updated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const connected = !live.offline && !!updated && !live.snapshot
  const outdated = connected && live.state?.version !== 4
  async function select(site: Platform) {
    if (!connected || outdated) {
      window.open(
        inbox && site !== 'youtube' ? inboxes[site] : addresses[site],
        '_blank',
        'noopener,noreferrer',
      )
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
              ? outdated
                ? 'Update connector'
                : ['Connector active', live.state?.build, time].filter(Boolean).join(' · ')
              : live.paused
                ? 'Waiting for Ito'
                : live.offline
                  ? 'Connector offline'
                  : 'Checking tabs…'}
        </small>
        <span className="grow" />
        <Action label="Check tabs now" onClick={live.refresh}>
          <RefreshCw />
        </Action>
      </div>
      {connected && !outdated && sites.some((s) => live.state?.sources[s]?.status === 'closed') && (
        <button
          className="primary"
          onClick={async () => {
            try {
              await prepareLocal(inbox)
              live.refresh()
              notify('Opened missing tabs in this window')
            } catch {
              notify('Could not open all tabs. Check Chrome permissions.')
            }
          }}
        >
          {inbox ? 'Open missing inboxes' : 'Open missing feeds'}
        </button>
      )}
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
            {inbox && site !== 'whatsapp' ? ' messages' : ''}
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
          Connect messaging apps
          <span className="grow" />
          <small>Inbox</small>
          <ArrowUpRight />
        </a>
      )}
      <small>
        {outdated
          ? 'Reload Ito Connector in Chrome and refresh Ito.'
          : connected
            ? inbox
              ? 'Select a chat to read its loaded text here. This can mark it read.'
              : 'Keep the source tabs open in this window. Ito checks every 15 seconds.'
            : live.snapshot
              ? 'This copy lasts until you reload. Enable Ito Connector for live updates.'
              : 'Open a service here to sign in. Ito needs its Chrome connector to read these tabs.'}
      </small>
      {live.issue && <small role="status">{live.issue}</small>}
      {(!connected || outdated) && !live.paused && (
        <details>
          <summary>Set up Ito Connector</summary>
          <p>
            In Chrome, go to chrome://extensions. Turn on Developer mode and load the unpacked
            connector folder, or reload its card after an update. Then refresh Ito. Keep the source
            tabs in this window.
          </p>
        </details>
      )}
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

export function ConnectionStatus() {
  const { live, open } = useApp()
  if (!live) return null
  const count = Object.values(live.state?.sources ?? {}).filter((s) => s?.status === 'ready').length
  return (
    <div className="row connection-status">
      <button className="quiet" onClick={() => open('accounts')}>
        {live.snapshot
          ? 'Snapshot · Connect accounts'
          : live.paused
            ? 'Waiting for Ito'
            : live.offline
              ? 'Connect accounts'
              : !live.state
                ? 'Checking tabs…'
                : live.state.version !== 4
                  ? 'Update connector'
                  : count
                    ? count + ' live · Accounts'
                    : 'Connect accounts'}
      </button>
      <span className="grow" />
      <Action
        label="Check tabs now"
        onClick={() => {
          live.refresh()
          if (live.offline) open('accounts')
        }}
      >
        <RefreshCw />
      </Action>
    </div>
  )
}
