import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Bookmark, House, MessageCircle, Plus, Search, Settings, Users } from 'lucide-react'
import {
  App,
  initial,
  readLibrary,
  writeLibrary,
  type Sheet,
  type Person,
  type Preferences,
} from './state'
import { empty, type Library } from './data'
import { combinedLibrary } from './combined'
import { Feed } from './Feed'
import { Sheets } from './Sheets'
import { Directory } from './Directory'
import { LiveInbox } from './LivePanel'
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
    return {
      ...initial,
      ...JSON.parse(localStorage.getItem(prefsKey) || '{}'),
    }
  } catch {
    return initial
  }
}
function Router() {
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
      navigate(location.hash)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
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
  const live = useLive(inbox)
  const fresh = live?.state?.library
  const library = useMemo(() => combinedLibrary(stored, fresh), [stored, fresh])
  let selected = ''
  try {
    selected = decodeURIComponent(id || '')
  } catch {
    /* Ignore invalid URL escapes. */
  }
  const channels = useMemo(() => new Map(library.channels.map((c) => [c.id, c.name])), [library])
  const people = useMemo(() => {
    const index = new Map<string, Person>()
    for (const { id, name } of library.channels) index.set(id, { id, name, items: [] })
    for (const entry of library.entries)
      if (entry.channel) index.get(entry.channel)?.items.push(entry)
    return [...index.values()].sort(
      (a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name),
    )
  }, [library])
  async function commit(data: Library) {
    await writeLibrary(data)
    setLibrary(data)
  }
  function update(patch: Partial<Preferences>) {
    setPrefs((previous) => ({ ...previous, ...patch }))
  }
  return (
    <App.Provider
      value={{ live, library, stored, channels, people, prefs, update, open, notify, commit }}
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
