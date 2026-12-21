import assert from 'node:assert/strict'
import test from 'node:test'
import { adjustWeights, defaultWeights, mixPosts, sources } from '../src/balance.ts'
import type { Source } from '../src/balance.ts'

const posts = (order: readonly Source[]) => order.map((source, id) => ({ source, id }))

test('changing one share preserves ratios and leaves the original weights untouched', () => {
  const initial = Object.freeze({ ...defaultWeights })
  assert.deepEqual(adjustWeights(initial, 'instagram', 55), {
    instagram: 55,
    youtube: 22.5,
    reddit: 15,
    x: 7.5,
  })
  assert.deepEqual(adjustWeights(initial, 'instagram', 40), initial)
})

test('shares total 100% at every tenth, even after leaving a single-source feed', () => {
  const solo = adjustWeights(defaultWeights, 'youtube', 120)
  assert.deepEqual(solo, { instagram: 0, youtube: 100, reddit: 0, x: 0 })
  assert.deepEqual(adjustWeights(solo, 'youtube', -10), {
    instagram: 33.4,
    youtube: 0,
    reddit: 33.3,
    x: 33.3,
  })
  for (const source of sources) {
    for (let i = 0; i <= 1000; i++) {
      const value = adjustWeights(defaultWeights, source, i / 10)
      assert.equal(value[source], i / 10)
      const tenths = Object.values(value).map((v) => Math.round(10 * v))
      assert.equal(
        tenths.reduce((a, b) => a + b, 0),
        1000,
      )
    }
  }
})

test('freshest two distinct sources open the feed, then shares guide ranking', () => {
  const order: Source[] = ['instagram', 'x', 'youtube', 'reddit']
  const input = posts(order.flatMap((s) => Array<Source>(60).fill(s)))
  const mixed = mixPosts(input, defaultWeights, sources)
  assert.deepEqual(mixed.slice(0, 2), [input[0], input[60]])
  assert.deepEqual(
    sources.map((s) => mixed.slice(0, 100).filter((p) => p.source === s).length),
    [40, 30, 20, 10],
  )
  for (const s of sources) {
    assert.deepEqual(
      mixed.filter((p) => p.source === s),
      input.filter((p) => p.source === s),
    )
  }
  assert.deepEqual(mixPosts(input, defaultWeights, sources), mixed)
})

test('the two-post cap preserves the ratios between smaller sources', () => {
  const input = posts(sources.flatMap((s) => Array<Source>(300).fill(s)))
  const weights = { instagram: 90, youtube: 5, reddit: 3, x: 2 }
  const first = mixPosts(input, weights, sources).slice(0, 300)
  assert.deepEqual(
    sources.map((s) => first.filter((p) => p.source === s).length),
    [200, 50, 30, 20],
  )
})

test('filters exclude disabled and zero-weight posts and preserve the order of a lone source', () => {
  const input = posts(['x', 'youtube', 'instagram', 'youtube', 'reddit'])
  const weights = adjustWeights(defaultWeights, 'x', 0)
  assert.deepEqual(mixPosts(input, weights, ['x', 'youtube']), [input[1], input[3]])
  assert.deepEqual(mixPosts(input, weights, ['x']), [])
  assert.deepEqual(mixPosts(input, weights, []), [])
  assert.deepEqual(mixPosts([], weights, sources), [])
})

test('even extreme preferences cap runs at two until alternatives run out', () => {
  const input = posts([...Array<Source>(20).fill('x'), 'instagram', 'reddit', 'youtube'])
  const result = mixPosts(input, adjustWeights(defaultWeights, 'x', 95), sources)
  assert.equal(result.length, input.length)
  assert.equal(new Set(result).size, input.length)
  let streak = 0
  let alternatives = 3
  for (const post of result) {
    if (post.source === 'x') {
      streak++
      if (alternatives) assert.ok(streak <= 2)
    } else {
      alternatives--
      streak = 0
    }
  }
})
