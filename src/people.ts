import type { Entry, Library } from './data.ts'
import type { ChatRow } from './direct.ts'
import type { Platform } from './live.ts'

export type Identity = { id: string; name: string; site: Platform; dm?: boolean }
export type Group = Identity[]
export type Person = Identity & { accounts: Group; items: Entry[]; avatar?: string }
export const identity = (row: ChatRow): Identity => ({
  id: 'dm/' + (row.site || 'whatsapp') + '/' + (row.path || row.name),
  site: row.site || 'whatsapp',
  name: row.name,
  dm: true,
})

export function groupAccounts(groups: Group[], a: Identity, b: Identity) {
  if (a.id === b.id) return groups
  const group = (account: Identity) =>
    groups.find((g) => g.some((c) => c.id === account.id)) ?? [account]
  const left = group(a),
    right = group(b)
  if (left === right) return groups
  return [[...left, ...right], ...groups.filter((g) => g !== left && g !== right)]
}
export function separate(groups: Group[], id: string) {
  return groups.map((g) => g.filter((a) => a.id !== id)).filter((g) => g.length > 1)
}

export function peopleFor(library: Library, groups: Group[], contacts: Identity[]) {
  const index = new Map<string, Person>()
  function add(accounts: Group) {
    const person: Person = { ...accounts[0], accounts, items: [] }
    for (const account of accounts) index.set(account.id, person)
  }
  groups.forEach(add)
  for (const c of contacts) if (!index.has(c.id)) add([c])
  for (const { id, name } of library.channels) {
    const site = id.startsWith('instagram/') ? 'instagram' : id.startsWith('x/') ? 'x' : 'youtube'
    if (!index.has(id)) add([{ id, name, site }])
  }
  for (const post of library.entries) {
    const person = post.channel && index.get(post.channel)
    if (person) {
      person.items.push(post)
      person.avatar ??= post.avatar
    }
  }
  const priority = (p: Person) =>
    p.accounts.length > 1 ? 3 : p.site !== 'youtube' && !p.dm ? 2 : p.dm ? 1 : 0
  return [...new Set(index.values())].sort(
    (a, b) =>
      priority(b) - priority(a) || b.items.length - a.items.length || a.name.localeCompare(b.name),
  )
}

export function profileLink(a: Identity) {
  if (a.dm) return
  if (a.site === 'youtube' && /^UC[\w-]{22}$/.test(a.id))
    return 'https://www.youtube.com/channel/' + a.id
  const handle = a.name.replace(/^@/, '')
  if (!/^[\w.]+$/.test(handle) || handle === '.' || handle === '..') return
  if (a.site === 'instagram') return 'https://www.instagram.com/' + handle + '/'
  if (a.site === 'x') return 'https://x.com/' + handle
}
