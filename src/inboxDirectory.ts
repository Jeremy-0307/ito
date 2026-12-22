import type { ChatRow } from './direct.ts'
import { identity } from './people.ts'

// Tab rows take precedence. Scanned rows may be outside WhatsApp's viewport,
// and saved rows only open a local copy. Never attach cached text based on a name.
export function inboxDirectory(visible: ChatRow[], indexed: ChatRow[], stored: ChatRow[]) {
  const rows = visible.slice()
  const seen = new Set(rows.map((r) => identity(r).id))
  for (const row of indexed) {
    const id = identity(row).id
    if (seen.has(id)) continue
    rows.push({ ...row, indexed: true })
    seen.add(id)
  }
  // Keep colliding stored titles so the conversation resolver can block
  // ambiguous names rather than silently picking one of the chats.
  for (const row of stored) {
    if (seen.has(identity(row).id)) continue
    rows.push({ ...row, cached: true })
  }
  return rows
}
