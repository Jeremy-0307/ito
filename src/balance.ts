export const sources = ['instagram', 'youtube', 'reddit', 'x'] as const
export type Source = (typeof sources)[number]
export type Weights = Record<Source, number>

export const defaultWeights: Weights = { instagram: 40, youtube: 30, reddit: 20, x: 10 }

/** Pass the weights from the start of a drag to preserve ratios across slider events. */
export function adjustWeights(weights: Weights, source: Source, value: number): Weights {
  if (!Number.isFinite(value)) return { ...weights }

  // Allocate in tenths of a percent. Give leftover tenths to the largest remainders.
  const fixed = Math.max(0, Math.min(1000, Math.round(value * 10)))
  const remaining = 1000 - fixed
  const others = sources.filter((key) => key !== source)
  const total = others.reduce((sum, key) => sum + Math.round(weights[key] * 10), 0)
  const divisor = total || others.length
  const shares = others.map((key) => {
    // Leaving a 100% source has no previous ratio, so split equally.
    const numerator = remaining * (total ? Math.round(weights[key] * 10) : 1)
    return { key, tenths: Math.floor(numerator / divisor), remainder: numerator % divisor }
  })
  const extra = remaining - shares.reduce((sum, share) => sum + share.tenths, 0)
  const result = { ...weights, [source]: fixed / 10 }
  shares.sort((a, b) => b.remainder - a.remainder)
  shares.forEach(({ key, tenths }, i) => {
    result[key] = (tenths + (i < extra ? 1 : 0)) / 10
  })
  return result
}

type Queue<T> = {
  source: Source
  items: T[]
  cursor: number
  score: number
  weight: number
}

/** Mix newest-first posts without reordering any source's own timeline. */
export function mixPosts<T extends { source: Source }>(
  posts: readonly T[],
  weights: Weights,
  enabled: readonly Source[],
): T[] {
  const queues = new Map<Source, Queue<T>>()
  for (const post of posts) {
    const { source } = post
    if (!enabled.includes(source) || !(weights[source] > 0)) continue
    const queue = queues.get(source)
    if (queue) queue.items.push(post)
    else
      queues.set(source, {
        source,
        items: [post],
        cursor: 0,
        score: 0,
        weight: Math.round(weights[source] * 10),
      })
  }

  const result: T[] = []
  let last: Source | undefined
  let streak = 0
  while (queues.size) {
    // Smooth weighted round robin. Every active queue accrues its share each turn,
    // including the two opening posts chosen by recency across distinct sources.
    const active = [...queues.values()]
    // A two-post cap means at most 2/3 of slots while other sources remain.
    // Cap the dominant queue's credit too, preserving the other sources' ratios.
    const rawTotal = active.reduce((sum, q) => sum + q.weight, 0)
    let total = 0
    for (const queue of active) {
      const credit = Math.min(queue.weight, 2 * (rawTotal - queue.weight))
      queue.score += credit
      total += credit
    }
    const opening = result.length < 2
    const candidates = active.filter(
      (q) =>
        active.length === 1 ||
        q.source !== last ||
        (!opening && streak < 2 && q.weight * 2 > total),
    )
    const next = candidates.reduce((best, q) => (!opening && q.score > best.score ? q : best))
    next.score -= total
    result.push(next.items[next.cursor++]!)
    streak = next.source === last ? streak + 1 : 1
    last = next.source
    if (next.cursor === next.items.length) queues.delete(next.source)
  }
  return result
}
