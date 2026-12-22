import type { Entry, Library } from './data.ts'
import type { ChatRow } from './direct.ts'
import type { Platform } from './live.ts'

export type Identity = {
  id: string
  name: string
  site: Platform
  dm?: boolean
  alias?: string
  replyVia?: Platform
}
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
  return [
    [...left, ...right.map(({ alias, replyVia, ...account }) => account)],
    ...groups.filter((g) => g !== left && g !== right),
  ]
}
export function separate(groups: Group[], id: string) {
  return groups
    .map((g) => {
      if (!g.some((a) => a.id === id)) return g
      return configured(
        g.filter((a) => a.id !== id),
        g[0],
      )
    })
    .filter((g) => g.length > 1)
}

export function peopleFor(library: Library, groups: Group[], contacts: Identity[]) {
  const index = new Map<string, Person>()
  function add(accounts: Group) {
    const person: Person = {
      ...accounts[0],
      name: accounts[0].alias || accounts[0].name,
      dm: accounts.some((a) => a.dm),
      accounts,
      items: [],
    }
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

// A user can identify a chat by its exact sidebar title even when the service
// has scrolled it out of view. Never infer a handle or an X thread ID.
export const accountTypes = {
  whatsapp: 'WhatsApp chat',
  instagram: 'Instagram chat',
  x: 'X chat',
  instagramHandle: 'Instagram profile',
  xHandle: 'X profile',
} as const
export type AccountType = keyof typeof accountTypes

export function accountType(a: Identity): AccountType | undefined {
  if (a.site === 'youtube') return
  if (a.dm) return a.site
  if (a.site === 'instagram') return 'instagramHandle'
  if (a.site === 'x') return 'xHandle'
}

function parseAccount(type: AccountType, input: string, visible: Identity[]): Identity {
  const value = input.trim()
  if (!value || value.length > 512) throw Error('Enter an account.')
  if (type === 'x') {
    const match = visible.filter((a) => a.dm && a.site === 'x' && a.id === value)
    if (match.length !== 1) throw Error('Choose a chat visible in the X inbox.')
    return match[0]
  }
  if (type === 'whatsapp' || type === 'instagram') {
    const id = 'dm/' + type + '/' + value
    if (visible.filter((c) => c.id === id).length > 1)
      throw Error('Multiple chats have this name. Choose a unique chat title.')
    if (/^https?:\/\//i.test(value)) throw Error('Enter the chat name as shown in the inbox.')
    return { site: type, name: value, id, dm: true }
  }
  const site = type === 'instagramHandle' ? 'instagram' : 'x'
  const profile =
    site === 'instagram'
      ? /^https:\/\/(?:www\.)?instagram\.com\/([\w.]+)\/?(?:[?#].*)?$/i
      : /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/(\w+)\/?(?:[?#].*)?$/i
  const handle = profile.exec(value)?.[1] ?? value.replace(/^@/, '')
  if (!(site === 'instagram' ? /^(?!\.{1,2}$)[\w.]{1,30}$/ : /^\w{1,15}$/).test(handle))
    throw Error('Enter a valid username or profile URL.')
  const name = '@' + handle
  return { site, name, id: site + '/' + name }
}

function sameAccount(a: Identity, b: Identity) {
  return a.dm || b.dm ? a.id === b.id : a.id.toLowerCase() === b.id.toLowerCase()
}

// The local label and reply preference belong to the group. Never rename a
// source identity or change the key the connector uses to verify a chat.
function configured(accounts: Group, settings: Pick<Identity, 'alias' | 'replyVia'>) {
  const { alias: oldName, replyVia: oldReply, ...first } = accounts[0] ?? {}
  if (!accounts.length) return []
  const alias = settings.alias?.trim()
  const replyVia = settings.replyVia
  return [
    {
      ...first,
      ...(alias && alias !== first.name ? { alias } : {}),
      ...(replyVia && accounts.some((a) => a.dm && a.site === replyVia) ? { replyVia } : {}),
    },
    ...accounts.slice(1),
  ]
}

export function editGroup(
  groups: Group[],
  original: Group,
  change:
    { type: AccountType; value: string; replace?: string } | { alias: string; replyVia?: Platform },
  visible: Identity[] = [],
) {
  const existing = groups.find((g) => g.some((a) => a.id === original[0].id))
  if (JSON.stringify(existing ?? [original[0]]) !== JSON.stringify(original))
    throw Error('Links changed in another tab. Reopen this profile to continue.')
  const accounts = [...original]
  if ('type' in change) {
    const next = parseAccount(change.type, change.value, visible)
    const index = accounts.findIndex((a) => a.id === change.replace)
    if (change.replace && (index < 0 || accountType(accounts[index]) !== change.type))
      throw Error('Choose the account to edit again.')
    if (groups.some((g) => g !== existing && g.some((a) => sameAccount(a, next))))
      throw Error('This account is already linked to another person. Review their links first.')
    if (accounts.some((a, i) => i !== index && accountType(a) === change.type))
      throw Error('This service is already linked. Use the edit button to change it.')
    if (index < 0) accounts.push(next)
    else accounts[index] = next
  }
  if (accounts.length < 2) throw Error('Link another account first.')
  const edited = configured(accounts, 'type' in change ? original[0] : change)
  return [edited, ...groups.filter((g) => g !== existing)]
}

export function linkPerson(
  groups: Group[],
  fields: Partial<Record<Exclude<AccountType, 'x'>, string>>,
  visible: Identity[] = [],
) {
  const accounts: Group = []
  for (const type of ['whatsapp', 'instagram', 'instagramHandle', 'xHandle'] as const) {
    const input = fields[type]?.trim()
    if (input) accounts.push(parseAccount(type, input, visible))
  }
  if (accounts.length < 2) throw Error('Enter at least two accounts for the same person.')
  const linked = groups.filter((group) =>
    group.some((a) => accounts.some((other) => sameAccount(other, a))),
  )
  if (linked.length > 1)
    throw Error('These accounts already belong to different people. Review their links first.')
  const existing = linked[0] ?? []
  const merged = [...existing]
  for (const a of accounts) {
    if (merged.some((other) => sameAccount(other, a))) continue
    if (merged.some((other) => other.site === a.site && !!other.dm === !!a.dm))
      throw Error('This person already has another account on that service. Unlink it first.')
    merged.push(a)
  }
  return [merged, ...groups.filter((group) => group !== existing)]
}
