import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Bookmark, House, MessageCircle, Plus, Search, Settings, Users } from 'lucide-react'
import { App, initial, readLibrary, writeLibrary, type Sheet, type Preferences } from './state'
import { empty, type Library } from './data'
import { combinedLibrary } from './combined'
import { Feed } from './Feed'
import { Sheets } from './Sheets'
import { Directory } from './Directory'
import { LiveInbox } from './Inbox'
import { peopleFor } from './people'
import { useLive } from './useLive'
import { Action } from './ui'
import './style.css'

const pages = [
  ['feed', 'Feed', House],
  ['messages', 'Messages', MessageCircle],
  ['people', 'People', Users],
  ['saved', 'Bookmarks', Bookmark],
  ['search', 'Search', Search],
] as const
const prefsKey = 'ito.prefs.v1'
function getPrefs(): Preferences {
  try {
    const stored: Preferences = {
      ...initial,
      ...JSON.parse(localStorage.getItem(prefsKey) || '{}'),
    }
    // Retain the user's original links without carrying over provider metadata
    // from a previous inbox integration.
    stored.groups = stored.groups.map((g) =>
      g.map(({ id, site, name, dm, alias, replyVia }) => ({
        id,
        site,
        name,
        dm,
        alias,
        replyVia,
      })),
    )
    return stored
  } catch {
    return initial
  }
}
function Router() {
  const [chatId, selectChat] = useState(() => {
    const requested = window.sessionStorage.getItem('ito.pendingChat')
    window.sessionStorage.removeItem('ito.pendingChat')
    return location.hash === '#messages' && requested ? requested : ''
  })
  const [route, navigate] = useState(location.hash)
  const [stored, setLibrary] = useState<Library>(empty)
  const [prefs, setPrefs] = useState(getPrefs)
  const [ready, markReady] = useState(false)
  const [sheet, open] = useState<Sheet | null>(null)
  const [toast, notify] = useState('')
  useEffect(() => {
    readLibrary()
      .then((data) => {
        setLibrary(data)
        markReady(true)
      })
      .catch(() => notify('Browser storage unavailable. Allow site data and reload.'))
    const onHash = () => {
      open(null)
      if (location.hash !== '#messages') selectChat('')
      navigate(location.hash)
    }
    window.addEventListener('hashchange', onHash)
    const syncPrefs = (event: StorageEvent) => {
      if (event.key === prefsKey && event.storageArea === localStorage) setPrefs(getPrefs())
    }
    window.addEventListener('storage', syncPrefs)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('storage', syncPrefs)
    }
  }, [])
  useEffect(() => {
    if (!toast || !ready) return
    const id = setTimeout(() => notify(''), 3000)
    return () => clearTimeout(id)
  }, [toast, ready])
  useEffect(() => {
    try {
      localStorage.setItem(prefsKey, JSON.stringify(prefs))
    } catch {
      notify('Preferences could not be saved. Check browser storage.')
    }
    document.documentElement.dataset.theme = prefs.light ? 'light' : 'dark'
  }, [prefs])
  const [path, id] = route.slice(1).split('/')
  const page = pages.find(([name]) => name === path)?.[0] || 'feed'
  const inbox = page === 'messages' && id !== 'archive'
  const live = useLive(inbox, chatId)
  const fresh = live?.feed ?? live?.state?.library
  const library = useMemo(() => combinedLibrary(stored, fresh), [stored, fresh])
  let selected = ''
  try {
    selected = decodeURIComponent(id || '')
  } catch {
    /* Ignore invalid URL escapes. */
  }
  const channels = useMemo(() => new Map(library.channels.map((c) => [c.id, c.name])), [library])
  const people = useMemo(
    () => peopleFor(library, prefs.groups, live?.contacts ?? []),
    [library, prefs.groups, live?.contacts],
  )
  async function commit(data: Library) {
    await writeLibrary(data)
    setLibrary(data)
  }
  function update(patch: Partial<Preferences>) {
    setPrefs((previous) => ({ ...previous, ...patch }))
  }
  return (
    <App.Provider
      value={{
        chatId,
        selectChat,
        live,
        library,
        stored,
        channels,
        people,
        prefs,
        update,
        open,
        notify,
        commit,
      }}
    >
      <div className="shell">
        <nav aria-label="Ito">
          <a className="word" href="#feed">
            Ito
          </a>
          {pages.map(([name, label, Icon]) => (
            <a
              key={name}
              title={label}
              href={'#' + name}
              aria-label={label}
              aria-current={name === page ? 'page' : undefined}
            >
              <Icon />
            </a>
          ))}
          <div className="grow" />
          <Action label="New link" onClick={() => open('link')}>
            <Plus />
          </Action>
          <Action label="Settings" onClick={() => open('settings')}>
            <Settings />
          </Action>
        </nav>
        <main key={page}>
          {ready &&
            (live && inbox ? (
              <LiveInbox />
            ) : page === 'people' || page === 'messages' ? (
              <Directory
                messages={page === 'messages'}
                selected={
                  page === 'messages' && id === 'archive' ? route.split('/')[2] || '' : selected
                }
              />
            ) : (
              <Feed page={page} />
            ))}
        </main>
        {sheet && <Sheets sheet={sheet} />}
        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </div>
    </App.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<Router />)
