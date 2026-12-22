import test from 'node:test'
import assert from 'node:assert/strict'
import { findEarlier } from '../src/earlier.ts'

const page = (...ids: string[]) => ids.map((id) => ({ id, text: id, outgoing: false }))
const active = () => true
const saved = page('a', 'b', 'c', 'd', 'e')

test('after reopening a chat, advance over known pages to the next older text', async () => {
  const calls: (string | undefined)[] = []
  const result = await findEarlier(
    saved,
    async (before) => {
      calls.push(before)
      if (calls.length === 1) return null
      if (!before) return page('c', 'd', 'e')
      if (before === 'c') return page('a', 'b', 'c')
      return page('earlier', 'a')
    },
    active,
  )
  assert.deepEqual(calls, ['a', undefined, 'c', 'a'])
  assert.deepEqual(result, page('earlier', 'a'))
})

test('stop at a mismatched page, a stuck source or a change of conversation', async () => {
  await assert.rejects(findEarlier(saved, async () => page('other'), active))
  let calls = 0
  assert.deepEqual(
    await findEarlier(
      saved,
      async () => {
        calls++
        return saved
      },
      active,
    ),
    [],
  )
  assert.equal(calls, 1)
  let stay = true
  assert.equal(
    await findEarlier(
      saved,
      async () => {
        stay = false
        return null
      },
      () => stay,
    ),
    undefined,
  )
})

test('allow one late background render and bound long backfills', async () => {
  let calls = 0
  assert.deepEqual(
    await findEarlier(saved, async () => (++calls === 1 ? [] : page('old', 'a')), active),
    page('old', 'a'),
  )
  calls = 0
  const long = page(...Array.from({ length: 100 }, (_, i) => String(i)))
  const result = await findEarlier(long, async () => long.slice(95 - ++calls), active)
  assert.equal(result, undefined)
  assert.equal(calls, 12)
})

test('a slow first scroll resumes at the visible edge, never a missing anchor', async () => {
  const calls: (string | undefined)[] = []
  await findEarlier(
    saved,
    async (before) => {
      calls.push(before)
      if (before) return null
      return calls.length === 2 ? [] : page('old', 'a')
    },
    active,
  )
  assert.deepEqual(calls, ['a', undefined, undefined])
})

test('a transient X scroll reset retries the saved ID without accepting an unrelated page', async () => {
  const old = saved.map((m) => ({ ...m, threadKey: '/i/chat/1-2' }))
  const calls: (string | undefined)[] = []
  const result = await findEarlier(
    old,
    async (before) => {
      calls.push(before)
      return calls.length === 1 ? null : page('earlier', 'a')
    },
    active,
  )
  assert.deepEqual(calls, ['a', 'a'])
  assert.deepEqual(result, page('earlier', 'a'))
  let attempts = 0
  await assert.rejects(
    findEarlier(old, async () => (++attempts === 1 ? null : page('another')), active),
  )
  assert.equal(attempts, 2)
})
