import { clear, createStore, get, promisifyRequest } from 'idb-keyval'
import { chatTime } from './conversations.ts'
import type { ChatRow, Line } from './direct.ts'
import { postFromUrl } from './embeds.ts'

type Capture = 'refresh' | 'earlier'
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

function hasImage(line: Line) {
  return !!line.image || !!line.images?.length
}

function withKnownImages(line: Line, known?: Line) {
  if (!known || hasImage(line) || !hasImage(known) || line.text !== known.text) return line
  return {
    ...line,
    ...(known.image ? { image: known.image } : {}),
    ...(known.images ? { images: known.images } : {}),
  }
}

// Provider IDs distinguish separate messages with identical content and
// let edits replace the right occurrence. Without IDs, compare ordered runs.
function fingerprint(line: Line) {
  if (line.id) return 'id:' + line.id
  // Image URLs can be signed again on every render. Compare paths in
  // memory, never persist them. Rendered blobs have no stable URL.
  const images = line.images?.length ? line.images : line.image ? [line.image] : undefined
  const paths = !line.links?.length
    ? images?.map((url) =>
        url.startsWith('data:') ? url : URL.canParse(url) ? new URL(url).pathname : undefined,
      )
    : undefined
  return JSON.stringify([
    line.time || null,
    line.outgoing,
    line.author || null,
    line.text,
    line.links,
    paths,
  ])
}

function withoutImage(line: Line) {
  if (hasImage(line) && !line.id && line.text)
    return fingerprint({ ...line, image: undefined, images: undefined })
}

function overlap(
  a: string[],
  b: string[],
  capture: Capture,
  bareA?: (string | undefined)[],
  bareB?: (string | undefined)[],
) {
  // Find the longest boundary match, including windows fully inside one another.
  // Equal-length runs of repeated replies can match both ends of a thread.
  let best = 0
  let offset
  for (let n = 1; n < a.length + b.length; n++) {
    const start = capture === 'earlier' ? n - b.length : a.length - n
    const left = Math.max(0, start)
    const right = Math.max(0, -start)
    const size = Math.min(a.length - left, b.length - right)
    if (size <= best) continue
    // A lone repeated reply at the newest edge is too weak to reverse an
    // explicit request for older messages. A provider ID is authoritative.
    if (capture === 'earlier' && start > 0 && size === 1 && b.length > 1 && !b[0].startsWith('id:'))
      continue
    let i = 0
    let exact = false
    while (i < size) {
      const x = left + i,
        y = right + i
      // Cached rows omit thumbnails. Recover them only beside an exact
      // match, and never equate two different live images by author.
      if (a[x] === b[y]) exact = true
      else if (bareA?.[x] !== b[y] && bareB?.[y] !== a[x]) break
      i++
    }
    if (i === size && exact) {
      best = size
      offset = start
      if (size === Math.min(a.length, b.length)) break
    }
  }
  return offset
}

function positions(keys: string[]) {
  const unique = new Map<string, number>()
  keys.forEach((key, i) => unique.set(key, unique.has(key) ? -1 : i))
  return unique
}

// A card can finish rendering between two texts after we first see them.
// Prefer real IDs. Without them, require two distinct, unambiguous matches
// in the same order before inferring where a gap belongs.
function anchors(a: string[], b: string[]) {
  const old = positions(a)
  const fresh = positions(b)
  const pairs: [number, number][] = []
  for (const [key, j] of fresh) {
    const i = old.get(key)
    if (i !== undefined && i >= 0 && j >= 0) pairs.push([i, j])
  }
  const ids = pairs.filter(([i]) => a[i].startsWith('id:'))
  if (ids.length) return ids
  return pairs.length >= 2 && pairs.every(([i], n) => !n || pairs[n - 1][0] < i) ? pairs : []
}

function join(
  old: Line[],
  incoming: Line[],
  capture: Capture,
  sameThread: boolean,
  gaps = true,
): Line[] {
  if (!old.length) return incoming
  if (!incoming.length) return old
  const a = old.map(fingerprint)
  const b = incoming.map(fingerprint)
  const cards = sameThread && (old.some(hasImage) || incoming.some(hasImage))
  const start = overlap(
    a,
    b,
    capture,
    cards ? old.map(withoutImage) : undefined,
    cards ? incoming.map(withoutImage) : undefined,
  )
  if (start !== undefined) {
    const page = cards ? incoming.map((m, i) => withKnownImages(m, old[start + i])) : incoming
    return [...old.slice(0, Math.max(0, start)), ...page, ...old.slice(start + incoming.length)]
  }
  if (!sameThread) return incoming
  if (gaps) {
    const combined: Line[] = []
    let left = 0
    let right = 0
    for (const [i, j] of anchors(a, b)) {
      if (i < left) continue
      combined.push(
        ...join(old.slice(left, i), incoming.slice(right, j), capture, true, false),
        withKnownImages(incoming[j], old[i]),
      )
      left = i + 1
      right = j + 1
    }
    if (left)
      return combined.concat(join(old.slice(left), incoming.slice(right), capture, true, false))
  }
  const first = chatTime(old[0].time)
  const end = chatTime(incoming.at(-1)?.time)
  return capture === 'earlier' || (first !== undefined && end !== undefined && end < first)
    ? [...incoming, ...old]
    : [...old, ...incoming]
}

export function mergeHistory(old: Line[], incoming: Line[], capture: Capture = 'refresh'): Line[] {
  const prior = windowKey(old)
  const next = windowKey(incoming)
  check(!prior || !next || prior === next)
  const combined = join(old, incoming, capture, !!prior && prior === next)
  const edits = new Map(incoming.filter((m) => m.id).map((m) => [m.id, m]))
  // A virtualized chat may re-render the caption before the photo loads.
  if (prior && prior === next) {
    for (const line of old) {
      if (!line.id || !hasImage(line)) continue
      const edit = edits.get(line.id)
      if (edit) edits.set(line.id, withKnownImages(edit, line))
    }
  }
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
    ...(line.id && line.id.length <= 1024 && !/\s|:\/\/|data:|blob:/i.test(line.id)
      ? { id: line.id }
      : {}),
    text: text(line.text, 10000),
    outgoing: line.outgoing === true,
    ...(line.time ? { time: text(line.time, 96) } : {}),
    ...(line.author ? { author: text(line.author, 512) } : {}),
    ...(links.length ? { links } : {}),
  }
}

function hasContent(item: Line) {
  return !!item.text.trim() || !!item.links?.length
}

// Compare the exact persisted projection inside the write transaction.
// A separate Ito tab may have added messages or edited one in the meantime.
function mirrorsStored(previous: Line[], old: Line[], threadKey: string) {
  if (previous.length < old.length) return false
  let i = 0
  for (const line of previous) {
    const item = clean(line, threadKey)
    if (!hasContent(item)) continue
    if (JSON.stringify(item) !== JSON.stringify(old[i++])) return false
  }
  return i === old.length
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

async function identifyPage(db: IDBObjectStore, lines: Line[], previous: Line[], prior?: string) {
  const ids = new Set(lines.map((line) => line.id!))
  const keys = await Promise.all(
    [...ids].map((id) => promisifyRequest<string | undefined>(db.get(anchorKey(id)))),
  )
  const matched = new Set(keys.filter((k): k is string => !!k))
  // Photo-only IDs never enter the anchor index. While the chat is open,
  // a shared ID still establishes continuity with the displayed window.
  const shared =
    !!prior && prior.startsWith('window/') && previous.some((m) => m.id && ids.has(m.id))
  if (shared && previous.some((m) => hasContent(clean(m, prior)))) matched.add(prior)
  check(matched.size <= 1)
  // The first visible message can be a photo. Avoid embedding its ID in
  // every saved text, even if the first text arrives on a later page.
  const threadKey = [...matched][0] ?? (shared ? prior : 'window/' + crypto.randomUUID())
  return { threadKey, shared }
}

export async function saveHistory(
  row: ChatRow,
  lines: Line[],
  capture: Capture = 'refresh',
  previous: Line[] = [],
): Promise<Line[]> {
  if (!lines.length) return lines
  const confirmed = windowKey(lines)
  const direct = verifiedKey(row, confirmed)
  const opaque =
    row.site === 'whatsapp' &&
    !direct &&
    lines.every((line) => line.id && /^[A-Za-z0-9_-]{16,128}$/.test(line.id))
  if (!opaque && (!direct || (!confirmed && !(row.site === 'x' && row.path)))) return lines

  const prior = previous.some(hasImage) ? windowKey(previous) : undefined
  return store('readwrite', async (db) => {
    const { threadKey, shared } = direct
      ? { threadKey: direct, shared: false }
      : await identifyPage(db, lines, previous, prior)
    const key = ['lines', row.site, threadKey]
    const old = (await promisifyRequest<Line[] | undefined>(db.get(key))) ?? []
    check(!old.length || windowKey(old) === threadKey)
    const liveCards = prior === threadKey || shared
    const current = liveCards && mirrorsStored(previous, old, threadKey)
    const photosOnly = lines.every((m) => !hasContent(clean(m, threadKey)))
    if (liveCards) {
      // Another tab may have edited a message outside the incoming page.
      const latest = current ? undefined : new Map(old.map((m) => [m.id, m]))
      const before = previous.map((m) => {
        const saved = m.id && latest?.get(m.id)
        if (saved && !mirrorsStored([m], [saved], threadKey)) return withKnownImages(saved, m)
        // An overlapping page can resolve the saved key of a photo-only window.
        return prior === threadKey ? m : { ...m, threadKey }
      })
      const page = confirmed ? lines : lines.map((m) => ({ ...m, threadKey }))
      lines = mergeHistory(before, page, capture)
    }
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
      if (!hasContent(item)) continue
      fresh.push(item)
      live.set(item, pending)
      pending = []
    }
    const last = fresh.at(-1)
    if (!last) return mergeHistory(old, pending, capture)
    live.get(last)!.push(...pending)
    // Matching again after removing images can split an already verified
    // sequence of repeated authors. Only reconcile if storage has changed.
    const merged = current ? fresh : mergeHistory(old, fresh, capture)
    const visible = merged.flatMap((m) => live.get(m) ?? [m]).slice(-limit)
    if (photosOnly) return visible
    if (opaque) {
      const retained = new Set(merged.map((m) => m.id))
      for (const m of old) if (m.id && !retained.has(m.id)) db.delete(anchorKey(m.id))
      for (const m of fresh) if (m.id && retained.has(m.id)) db.put(threadKey, anchorKey(m.id))
    }
    db.put(merged, key)
    db.put(meta, ['row', row.site, threadKey])
    await promisifyRequest(db.transaction)
    return visible
  })
}

export const clearHistory = (): Promise<void> => clear(store)
