import { useEffect, useRef, useState } from 'react'
import { Check, Image, Maximize2, X } from 'lucide-react'
import { embedFor, postFromUrl } from './embeds'
import { PostViewer } from './PostViewer'
import { AccountPicker, LinkByName } from './LinkAccounts'
import { Balance, SourceFilter, Original, EntryActions, postTitle } from './Feed'
import { LiveSources, LocalHistorySettings, Shortcuts } from './LivePanel'
import { clearHistory } from './localHistory'
import { Action, Photo, Brand } from './ui'
import { empty, link, merge, parseChat, parseLibrary, type Entry } from './data'
import { type Sheet, initial, useApp } from './state'

function Importer({ chat }: { chat: boolean }) {
  const { open, commit, stored: library, notify, live } = useApp()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function read(files: File[]) {
    if (!files.length) return
    setBusy(true)
    try {
      let data = library
      for (const file of files) {
        if (file.size > 50_000_000) throw Error('Choose an export smaller than 50 MB.')
        const text = await file.text()
        const parsed = chat ? { ...empty, chats: [parseChat(text, file.name)] } : parseLibrary(text)
        data = merge(data, parsed)
      }
      await commit(data)
      notify(
        chat
          ? data.chats.length + ' conversations'
          : data.entries.length.toLocaleString() +
              ' links · ' +
              data.channels.length.toLocaleString() +
              ' channels',
      )
      open(null)
      location.hash = chat ? (live?.personal ? 'messages/archive/0' : 'messages/0') : 'feed'
    } catch (e) {
      setError(
        e instanceof Error && !(e instanceof SyntaxError)
          ? e.message
          : 'Check the file format and try again.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <h2>{chat ? 'Import conversation' : 'Import library'}</h2>
      <p>
        {chat
          ? 'Choose a WhatsApp .txt export without media. A matching file name replaces that conversation.'
          : 'Select Watch Later and channel files together, or load a list of links. Supports CSV and JSON.'}
      </p>
      {!chat && (
        <details>
          <summary>Supported columns</summary>
          <p>
            Use video_id or Video ID for videos, channel_id and channel for creators, or url and an
            optional title for individual links.
          </p>
        </details>
      )}
      <p>Files stay in this browser.</p>
      <input
        type="file"
        aria-label={chat ? 'Chat file' : 'Library files'}
        accept={chat ? '.txt' : '.csv,.json'}
        disabled={busy}
        multiple={!chat}
        onChange={(e) => {
          read(Array.from(e.target.files || []))
          e.target.value = ''
        }}
      />
      {busy && <p>Importing…</p>}
      {error && <p role="alert">{error}</p>}
    </>
  )
}

function NewLink() {
  const { stored: library, commit, open, notify } = useApp()
  const [error, setError] = useState('')
  const [url, setUrl] = useState('')
  const post = postFromUrl(url)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const fields = new FormData(e.currentTarget)
        const item = link(String(fields.get('url')), String(fields.get('label')))
        if (!item) return setError('Use an Instagram, YouTube, Reddit or X link.')
        if (library.entries.some((v) => v.url === item.url))
          return setError('This link is already in your library.')
        try {
          await commit(merge(library, { ...empty, entries: [item] }))
          open(null)
          notify('Added to library')
          location.hash = 'feed'
        } catch {
          setError('Could not save the link. Check browser storage.')
        }
      }}
    >
      <h2>Add link</h2>
      <label>
        Post URL
        <input
          name="url"
          autoFocus
          type="url"
          required
          maxLength={2048}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </label>
      <label>
        Title (optional)
        <input name="label" maxLength={220} />
      </label>
      {error && <p role="alert">{error}</p>}
      {post && (
        <button className="secondary" type="button" onClick={() => open(post)}>
          Open in Ito
        </button>
      )}
      <button className="primary">Save to library</button>
    </form>
  )
}

function Details({ item }: { item: Entry }) {
  const { open, channels, prefs } = useApp()
  const [preview, showPreview] = useState(false)
  const embed = embedFor(item, prefs.light)
  const viewing = embed && !preview
  return (
    <>
      <div className="row post-top">
        <Brand source={item.source} />
        <small className="grow">
          {item.author || channels.get(item.channel || '')} {item.date}
        </small>
        {embed && (item.image || item.title !== embed.title) && (
          <Action
            label={viewing ? 'Show preview' : 'Open in Ito'}
            onClick={() => showPreview(!preview)}
          >
            {viewing ? <Image /> : <Maximize2 />}
          </Action>
        )}
        {embed && <Original item={item} />}
      </div>
      {viewing ? (
        <>
          {item.source === 'youtube' && item.title !== embed.title && <h2>{postTitle(item)}</h2>}
          <PostViewer embed={embed} />
        </>
      ) : (
        <>
          <h2>{postTitle(item)}</h2>
          <Photo item={item} large />
        </>
      )}
      {item.description && <p>{item.description}</p>}
      {item.tags?.length ? <small>{item.tags.join(' · ')}</small> : null}
      {item.restricted && <p>Access to this video may be limited.</p>}
      <div className="row">
        {!embed && <Original item={item} />}
        <span className="grow" />
        <EntryActions item={item} />
      </div>
      {item.channel && channels.has(item.channel) && (
        <a
          className="quiet"
          href={'#people/' + encodeURIComponent(item.channel)}
          onClick={() => open(null)}
        >
          More from this channel
        </a>
      )}
    </>
  )
}

function Snapshot() {
  const { live, open } = useApp()
  const [error, report] = useState(false)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        try {
          live?.load(String(new FormData(event.currentTarget).get('data')))
          event.currentTarget.reset()
          open(null)
          location.hash = 'feed'
          document.querySelector('main')?.scrollTo(0, 0)
        } catch {
          report(true)
        }
      }}
    >
      <h2>Load tab snapshot</h2>
      <p>Paste a JSON snapshot of your open sources. It stays in this tab until you reload.</p>
      <textarea
        aria-label="Tab snapshot"
        name="data"
        spellCheck={false}
        autoComplete="off"
        rows={4}
        autoFocus
        required
        maxLength={2000000}
      />
      {error && (
        <small role="alert">Check that the snapshot contains posts or chat previews.</small>
      )}
      <button className="primary">Show snapshot</button>
    </form>
  )
}

export function Sheets({ sheet }: { sheet: Sheet }) {
  const { live, prefs, update, open, commit, notify } = useApp()
  const profile = typeof sheet !== 'string' && 'accounts' in sheet
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={typeof sheet === 'string' ? sheet : profile ? 'Linked accounts' : 'Post details'}
      onCancel={() => open(null)}
      onClick={(e) => {
        if (e.target === ref.current) open(null)
      }}
    >
      <div className="panel">
        <Action extra="close" label="Close" onClick={() => open(null)}>
          <X />
        </Action>
        {sheet === 'accounts' && (
          <>
            <h2>Accounts</h2>
            <LiveSources inbox={live?.inbox} settings />
            {live?.inbox && <LocalHistorySettings />}
            {live?.inbox && <LinkByName />}
          </>
        )}
        {sheet === 'settings' && (
          <>
            <h2>Settings</h2>
            <button
              className="pick"
              aria-pressed={prefs.light}
              onClick={() => update({ light: !prefs.light })}
            >
              Light mode{prefs.light && <Check />}
            </button>
            <button
              className="pick"
              aria-pressed={prefs.thumbnails}
              onClick={() => update({ thumbnails: !prefs.thumbnails })}
            >
              YouTube thumbnails{prefs.thumbnails && <Check />}
            </button>
            <small>
              Loading thumbnails shares displayed video IDs with YouTube’s image servers.
            </small>
            {live ? <LiveSources inbox={live.inbox} settings /> : <Shortcuts />}
            <LocalHistorySettings />
            <button className="pick" onClick={() => open('import')}>
              Import library
            </button>
            <button className="pick" onClick={() => open('chat')}>
              Import conversation
            </button>
            <button className="quiet danger" onClick={() => open('clear')}>
              Clear local data
            </button>
            <small>Ito · Stored only in this browser</small>
          </>
        )}
        {sheet === 'snapshot' && <Snapshot />}
        {sheet === 'clear' && (
          <>
            <h2>Clear local data?</h2>
            <p>
              {live?.personal
                ? 'Remove saved chat history, imports, linked accounts, bookmarks and preferences from Ito? Your source tabs stay signed in.'
                : 'This removes all imports, bookmarks, and preferences from this browser. Original files stay unchanged.'}
            </p>
            <div className="row">
              <button className="secondary" onClick={() => open(null)}>
                Cancel
              </button>
              <button
                className="danger"
                onClick={async () => {
                  try {
                    if (live?.personal) await clearHistory()
                    await commit(empty)
                    live?.clear()
                    update(initial)
                    open(null)
                    location.hash = 'feed'
                  } catch {
                    notify('Could not clear this library.')
                  }
                }}
              >
                Clear data
              </button>
            </div>
          </>
        )}
        {(sheet === 'import' || sheet === 'chat') && <Importer chat={sheet === 'chat'} />}
        {sheet === 'link' && <NewLink />}
        {sheet === 'filter' && <SourceFilter />}
        {sheet === 'balance' && (
          <>
            <Balance />
            {live && <LiveSources />}
          </>
        )}
        {typeof sheet !== 'string' &&
          (profile ? <AccountPicker {...sheet} /> : <Details item={sheet} />)}
      </div>
    </dialog>
  )
}
