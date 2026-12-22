import type { Line } from './direct.ts'

// After a reload, the oldest saved ID is often outside the service's rendered
// window. Walk back through known pages until we reach new text. Stop if the
// source changes, the user leaves, or the rendered page stops advancing.
export async function findEarlier(
  previous: Line[],
  read: (before?: string) => Promise<Line[] | null>,
  active: () => boolean,
) {
  const known = new Set(previous.flatMap((m) => (m.id ? [m.id] : [])))
  const deadline = Date.now() + 8000
  let before: string | undefined = previous[0]?.id
  let retried = false
  let retriedX = false
  for (let n = 0; n < 12 && Date.now() < deadline && active(); n++) {
    let page = await read(before)
    if (!active()) return
    // X can jump to the newest message while its virtual log is loading.
    // Retry the exact saved ID once. The connector revalidates the path and
    // label on every attempt and never selects another conversation here.
    if (
      page === null &&
      before &&
      !retriedX &&
      previous[0]?.threadKey?.startsWith('/i/chat/') &&
      Date.now() < deadline
    ) {
      retriedX = true
      page = await read(before)
      if (!active()) return
    }
    if (page === null && before && n === 0 && Date.now() < deadline) {
      // Retry once from the visible window. Match real IDs before accepting it.
      before = undefined
      page = await read()
      if (!active()) return
    }
    if (page === null) throw Error('Conversation changed')
    if (!page.length) {
      // In a background tab WhatsApp can render just after a scroll timeout.
      if (retried || !known.size) return []
      retried = true
      continue
    }
    if (!known.size) return page
    if (!page.some((m) => m.id && known.has(m.id))) throw Error('No overlap')
    if (page.some((m) => !m.id || !known.has(m.id))) return page
    if (!page[0].id || page[0].id === before) return []
    before = page[0].id
  }
  return
}
