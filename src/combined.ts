import { merge, type Entry, type Library } from './data.ts'

// Keep the two inputs independent. The displayed library is never written to IndexedDB.
export function combinedLibrary(saved: Library, live?: Library): Library {
  if (!live?.entries.length) return saved
  const entries = new Map(saved.entries.map((item) => [item.url, item]))
  const current = live.entries.map((item) => {
    const imported = entries.get(item.url)
    if (!imported) return item
    return {
      ...imported,
      ...item,
      channel: imported.channel || item.channel,
      date: item.date || imported.date,
    }
  })
  const used = new Set(current.map((item) => item.channel))
  return merge(saved, {
    entries: current,
    channels: live.channels.filter((channel) => used.has(channel.id)),
    chats: [],
  })
}

export function bookmarked(saved: string[], kept: Entry[] | undefined, library: Library) {
  const byURL = new Map([...(kept ?? []), ...library.entries].map((item) => [item.url, item]))
  return saved.flatMap((url) => byURL.get(url) ?? [])
}
