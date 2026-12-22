import { clear, createStore, get, promisifyRequest } from 'idb-keyval'
import { chatTime } from './conversations.ts'
import type { ChatRow, Line } from './direct.ts'
import { postFromUrl } from './embeds.ts'

type SavedRow = ChatRow & { threadKey: string }
const store = createStore('ito-history-v1', 'threads')
const limit = 2500

function check(condition: unknown): asserts condition {
  if (!condition) throw Error('Could not verify the conversation identity.')
}

function normalize(key: string) {
  check(typeof key === 'string' && key.length <= 512 && !/[\s?#\x00-\x1f]|:\/\//.test(key))
  return key.replace(/\/$/, '')
}

function verifiedKey(row: ChatRow, supplied?: string) {
  const keys = [row.threadKey, row.path, supplied].filter((k): k is string => k !== undefined)
  if (!keys.length) return
  const key = normalize(keys[0])
  check(key && keys.every((k) => normalize(k) === key))
  if (row.site === 'x') check(/^\/i\/chat\/[\w:-]+$/.test(key))
  else if (row.site === 'instagram') check(/^\/direct\/t\/[\w-]+$/.test(key))
  else check(row.site === 'whatsapp' && !key.startsWith('/'))
  return key
}

function windowKey(lines: Line[]) {
  const key = lines.find((line) => line.threadKey !== undefined)?.threadKey
  if (key === undefined) return
  const value = normalize(key)
  check(value && lines.every((line) => line.threadKey && normalize(line.threadKey) === value))
  return value
}

// Provider IDs distinguish separate messages with identical content and
// let edits replace the right occurrence. Without IDs, compare ordered runs.
function fingerprint(line: Line) {
  return line.id
    ? 'id:' + line.id
    : JSON.stringify([line.time, line.outgoing, line.author, line.text, line.links])
}

function overlap(a: string[], b: string[]) {
  // Find the longest boundary match, including windows fully inside one another.
  let best = 0
  let offset
  for (let start = a.length - 1; start > -b.length; start--) {
    const left = Math.max(0, start)
    const right = Math.max(0, -start)
    const size = Math.min(a.length - left, b.length - right)
    if (size <= best) continue
    let i = 0
    while (i < size && a[left + i] === b[right + i]) i++
    if (i === size) {
      best = size
      offset = start
      if (size === Math.min(a.length, b.length)) break
    }
  }
  return offset
}

export function mergeHistory(old: Line[], incoming: Line[]): Line[] {
  const prior = windowKey(old)
  const next = windowKey(incoming)
  check(!prior || !next || prior === next)
  if (!incoming.length) return old.slice(-limit)
  const start = overlap(old.map(fingerprint), incoming.map(fingerprint))
  let combined: Line[]
  if (start !== undefined) {
    combined = [
      ...old.slice(0, Math.max(0, start)),
      ...incoming,
      ...old.slice(start + incoming.length),
    ]
  } else if (prior && prior === next) {
    // A previously missing row may appear between two known IDs.
    const positions = new Map(old.map((m, i) => [m.id, i]))
    let left = 0
    let right = 0
    combined = []
    for (const [i, m] of incoming.entries()) {
      const match = m.id ? positions.get(m.id) : undefined
      if (match === undefined || match < left) continue
      combined.push(...old.slice(left, match), ...incoming.slice(right, i + 1))
      left = match + 1
      right = i + 1
    }
    if (left) combined.push(...old.slice(left), ...incoming.slice(right))
    else {
      const first = chatTime(old[0].time)
      const end = chatTime(incoming.at(-1)?.time)
      combined =
        first !== undefined && end !== undefined && end < first
          ? [...incoming, ...old]
          : [...old, ...incoming]
    }
  } else {
    // No shared identity or overlap to associate two unrelated snapshots.
    combined = incoming
  }
  const edits = new Map(incoming.filter((m) => m.id).map((m) => [m.id, m]))
  const seen = new Set<string>()
  const result: Line[] = []
  for (const message of combined) {
    if (message.id && seen.has(message.id)) continue
    if (message.id) seen.add(message.id)
    result.push(message.id ? (edits.get(message.id) ?? message) : message)
  }
  return result.slice(-limit)
}

// Keep just text and canonical shared posts. Temporary attachment URLs,
// tracking parameters and arbitrary DOM attributes should never reach disk.
function text(value: string, max: number) {
  return value
    .slice(0, max)
    .replace(
      /\b(?:https?:\/\/|www\.|blob:|data:)[^\s<>"']+/gi,
      (url) => postFromUrl(/^www\./i.test(url) ? 'https://' + url : url)?.url ?? '',
    )
}

function clean(line: Line, threadKey: string): Line {
  const links = [
    ...new Set(
      (line.links ?? [])
        .slice(0, 8)
        .map((link) => postFromUrl(link)?.url)
        .filter((u): u is string => !!u),
    ),
  ]
  return {
    threadKey,
    ...(line.id && line.id.length <= 1024 && !/\s|:\/\//.test(line.id) ? { id: line.id } : {}),
    text: text(line.text, 10000),
    outgoing: line.outgoing === true,
    ...(line.time ? { time: text(line.time, 96) } : {}),
    ...(line.author ? { author: text(line.author, 512) } : {}),
    ...(links.length ? { links } : {}),
  }
}

export async function loadHistory(row: ChatRow, threadKey?: string): Promise<Line[]> {
  const key = verifiedKey(row, threadKey)
  if (!key) return []
  const messages = (await get<Line[]>(['lines', row.site, key], store)) ?? []
  check(!messages.length || windowKey(messages) === key)
  return messages
}

export async function listHistory(): Promise<SavedRow[]> {
  return store('readonly', (db) =>
    promisifyRequest<SavedRow[]>(db.getAll(IDBKeyRange.bound(['row'], ['row', []]))),
  )
}

// WhatsApp Web sometimes exposes only opaque message IDs. Associate pages
// by shared IDs inside the same transaction as the text. A title match alone
// cannot establish continuity, even if the title is unique in the sidebar.
const anchorKey = (id: string) => ['anchor', 'whatsapp', id]

async function identifyPage(db: IDBObjectStore, lines: Line[]) {
  const ids = [...new Set(lines.map((line) => line.id!))]
  const keys = await Promise.all(
    ids.map((id) => promisifyRequest<string | undefined>(db.get(anchorKey(id)))),
  )
  const matched = new Set(keys.filter((k): k is string => !!k))
  check(matched.size <= 1)
  return [...matched][0] ?? 'window/' + ids[0]
}

export async function saveHistory(row: ChatRow, lines: Line[]): Promise<Line[]> {
  if (!lines.length) return lines
  const confirmed = windowKey(lines)
  const direct = verifiedKey(row, confirmed)
  const opaque =
    row.site === 'whatsapp' &&
    !direct &&
    lines.every((line) => line.id && /^[A-Za-z0-9_-]{16,128}$/.test(line.id))
  if (!opaque && (!direct || (!confirmed && !(row.site === 'x' && row.path)))) return lines

  return store('readwrite', async (db) => {
    const threadKey = direct ?? (await identifyPage(db, lines))
    const key = ['lines', row.site, threadKey]
    const old = (await promisifyRequest<Line[] | undefined>(db.get(key))) ?? []
    check(!old.length || windowKey(old) === threadKey)
    const meta: SavedRow = {
      threadKey,
      site: row.site,
      name: text(row.name, 512),
      time: text(row.time, 96),
      preview: text(row.preview, 240),
      unread: false,
      ...(row.path ? { path: row.path } : {}),
    }
    // Compare only persistable rows. An image between two texts otherwise
    // splits the overlap on each refresh and duplicates both texts.
    const fresh: Line[] = []
    const live = new Map<Line, Line[]>()
    let pending: Line[] = []
    for (const message of lines.slice(-limit)) {
      const item = clean(message, threadKey)
      pending.push(message.threadKey ? message : { ...message, threadKey })
      if (!item.text && !item.links?.length) continue
      fresh.push(item)
      live.set(item, pending)
      pending = []
    }
    const last = fresh.at(-1)
    if (!last) return [...old, ...pending].slice(-limit)
    live.get(last)!.push(...pending)
    const merged = mergeHistory(old, fresh)
    if (opaque) {
      const retained = new Set(merged.map((m) => m.id))
      for (const m of old) if (m.id && !retained.has(m.id)) db.delete(anchorKey(m.id))
      for (const m of fresh) if (m.id && retained.has(m.id)) db.put(threadKey, anchorKey(m.id))
    }
    db.put(merged, key)
    db.put(meta, ['row', row.site, threadKey])
    await promisifyRequest(db.transaction)
    return merged.flatMap((m) => live.get(m) ?? [m]).slice(-limit)
  })
}

export const clearHistory = (): Promise<void> => clear(store)
