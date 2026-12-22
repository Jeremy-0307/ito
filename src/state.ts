import type { Group, Person } from './people'
import type { useLive } from './useLive'
import { createContext, useContext } from 'react'
import { createStore, get, set } from 'idb-keyval'
import { defaultWeights, sources, type Source, type Weights } from './balance'
import { empty, type Library, type Entry } from './data'

export type Preferences = {
  groups: Group[]
  light: boolean
  thumbnails: boolean
  weights: Weights
  enabled: Source[]
  kept?: Entry[]
  saved: string[]
  viewed: string[]
}
export const initial: Preferences = {
  groups: [],
  kept: [],
  light: false,
  thumbnails: false,
  weights: defaultWeights,
  enabled: [...sources],
  saved: [],
  viewed: [],
}

const store = createStore('ito-local-v1', 'library')
export const readLibrary = async () => (await get<Library>('content', store)) || empty
export const writeLibrary = (library: Library) => set('content', library, store)

export type ProfileSheet = {
  accounts: Group
  onChange?: (id: string) => void
}
export type Sheet =
  | ProfileSheet
  | 'accounts'
  | 'settings'
  | 'import'
  | 'link'
  | 'filter'
  | 'balance'
  | 'snapshot'
  | 'clear'
  | 'chat'
  | Entry

type AppContext = {
  chatId: string
  selectChat: (id: string) => void
  live?: ReturnType<typeof useLive>
  library: Library
  stored: Library
  prefs: Preferences
  people: Person[]
  channels: Map<string, string>
  update: (change: Partial<Preferences>) => void
  commit: (library: Library) => Promise<void>
  open: (sheet: Sheet | null) => void
  notify: (text: string) => void
}
export const App = createContext<AppContext | null>(null)
export const useApp = () => useContext(App)!
export function toggle<T>(list: T[], item: T) {
  return list.includes(item) ? list.filter((x) => x !== item) : [item, ...list]
}
