import type { ChatRow, Line } from './direct.ts'
import { identity, type Group } from './people.ts'

export type Conversation = {
  id: string
  name: string
  rows: ChatRow[]
  latest: ChatRow
  ambiguous: boolean
}
export type Part = { row: ChatRow; line: Line; preview?: boolean }

// Chat times are local. Keep unknown timestamps unknown. Never guess an
// ambiguous numeric date or synthesize an order inside one service.
export function chatTime(input: string | undefined, now = Date.now()) {
  if (!input) return
  const s = input
    .trim()
    .toLowerCase()
    .replace(/[\u200e\u200f]/g, '')
  const relative = /^(\d+)\s*(s|m|h|d|w|min|sec|hr|day)s?$/.exec(s)
  if (relative) {
    const unit = (
      {
        s: 1,
        sec: 1,
        m: 60,
        min: 60,
        h: 3600,
        hr: 3600,
        d: 86400,
        day: 86400,
        w: 604800,
      } as Record<string, number>
    )[relative[2]]
    return now - Number(relative[1]) * unit * 1000
  }
  if (/^(yesterday|ayer)$/.test(s)) return now - 86400000
  if (/^\d{4}-\d\d-\d\dt/.test(s) && Number.isFinite(Date.parse(input))) return Date.parse(input)
  const stamp =
    /^(\d{1,2}):(\d{2})(?::(\d\d))?\s*([ap])?\.?\s*m?\.?(?:,\s*(\d{1,2})\/(\d{1,2})\/(\d{4}))?$/.exec(
      s,
    )
  if (!stamp) return
  let hour = Number(stamp[1])
  if (hour > 23 || Number(stamp[2]) > 59) return
  if (stamp[4]) hour = (hour % 12) + (stamp[4] === 'p' ? 12 : 0)
  const date = new Date(now)
  if (stamp[5]) {
    const a = Number(stamp[5]),
      b = Number(stamp[6])
    const today = date.getDate(),
      month = date.getMonth() + 1
    if ((a === month && b === today) || (b === month && a === today))
      date.setFullYear(Number(stamp[7]))
    else if (a > 12 || b > 12 || a === b)
      date.setFullYear(Number(stamp[7]), Math.min(a, b) - 1, Math.max(a, b))
    else return
  }
  date.setHours(hour, Number(stamp[2]), Number(stamp[3] ?? 0), 0)
  return date.getTime()
}

export function conversations(rows: ChatRow[], groups: Group[], now = Date.now()) {
  const links = new Map(groups.flatMap((g) => g.filter((a) => a.dm).map((a) => [a.id, g] as const)))
  const byPerson = new Map<string, Conversation>()
  const time = (row: ChatRow) => chatTime(row.time, now) ?? -Infinity
  for (const row of rows) {
    const account = identity(row)
    const group = links.get(account.id)
    const id = group?.[0].id ?? account.id
    const existing = byPerson.get(id)
    if (!existing) {
      byPerson.set(id, {
        id,
        name: group?.[0].name ?? row.name,
        rows: [row],
        latest: row,
        ambiguous: false,
      })
      continue
    }
    if (existing.rows.some((r) => identity(r).id === account.id)) existing.ambiguous = true
    existing.rows.push(row)
    if (time(row) > time(existing.latest)) existing.latest = row
  }
  return [...byPerson.values()].sort((a, b) => time(b.latest) - time(a.latest))
}

// Merge the streams in order. An undated message stays adjacent to the
// next known timestamp in its own chat, without displaying a guessed time.
export function timeline(streams: Part[][], now = Date.now()) {
  const ordered = streams.flatMap((parts) => {
    let next = chatTime(parts.at(-1)?.row.time, now) ?? Infinity
    const result = []
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i]
      next = chatTime(part.line.time, now) ?? next
      result.push({ part, order: next })
    }
    return result.reverse()
  })
  const previous = new Map<ChatRow, number>()
  for (const item of ordered) {
    item.order = Math.max(item.order, previous.get(item.part.row) ?? -Infinity)
    previous.set(item.part.row, item.order)
  }
  return ordered.sort((a, b) => a.order - b.order).map((i) => i.part)
}
