import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clearHistory,
  loadHistory,
  listHistory,
  mergeHistory,
  saveHistory,
} from '../src/localHistory.ts'
import type { ChatRow, Line } from '../src/direct.ts'

const key = 'whatsapp/peer@test'
const row: ChatRow = {
  site: 'whatsapp',
  name: 'Same name',
  preview: 'Latest',
  time: '09:05',
  unread: true,
}
const msg = (id: string, threadKey = key): Line => ({ id, threadKey, text: id, outgoing: false })
const raw = (text: string): Line => ({ text, outgoing: false })

test('history matches overlapping windows in both directions, preserving repeated replies', () => {
  const older = ['one', 'ok', 'ok'].map(raw)
  const newer = ['ok', 'ok', 'last'].map(raw)
  const both = [...older, raw('last')]
  assert.deepEqual(mergeHistory(older, newer), both)
  assert.deepEqual(mergeHistory(newer, older), both)
  assert.deepEqual(mergeHistory(both, both), both)
  assert.deepEqual(mergeHistory(both, older.slice(1)), both)
  assert.deepEqual(mergeHistory(older, [raw('unrelated')]), [raw('unrelated')])
  const a = msg('a')
  const b = { ...msg('b'), text: a.text }
  const edit = { ...b, text: 'edited' }
  assert.deepEqual(mergeHistory([a, b], [edit, edit]), [a, edit])
  assert.throws(() => mergeHistory([a], [msg('a', 'whatsapp/other@test')]))
})

test('identically named chats and overlapping message IDs never cross account boundaries', async () => {
  await clearHistory()
  const second = 'whatsapp/other@test'
  await saveHistory(row, [msg('one')])
  await saveHistory(row, [{ ...msg('one', second), text: 'Other source' }])
  assert.deepEqual(await loadHistory(row), [])
  assert.deepEqual(await loadHistory(row, key), [msg('one')])
  assert.equal((await loadHistory({ ...row, threadKey: second }))[0].text, 'Other source')
  await assert.rejects(saveHistory({ ...row, threadKey: second }, [msg('incorrect')]))
  await assert.rejects(saveHistory(row, [msg('a'), msg('b', second)]))
  await saveHistory({ ...row, threadKey: key }, [raw('Unverified')])
  assert.deepEqual(await loadHistory(row, key), [msg('one')])
  const ig: ChatRow = { ...row, site: 'instagram' }
  const igKey = '/direct/t/12'
  await saveHistory(ig, [msg('ig', igKey)])
  assert.deepEqual(await loadHistory(ig, igKey), [msg('ig', igKey)])
  const x: ChatRow = { ...row, site: 'x', path: '/i/chat/one-two/' }
  await saveHistory(x, [raw('X')])
  assert.equal((await loadHistory(x))[0].text, 'X')
  await assert.rejects(saveHistory(x, [msg('wrong', '/i/chat/another')]))
  assert.equal((await listHistory()).length, 4)
  await clearHistory()
  assert.deepEqual(await listHistory(), [])
  assert.deepEqual(await loadHistory(x), [])
})

test('directory stores safe metadata and canonical posts while live images stay in memory', async () => {
  await clearHistory()
  const source = { ...row, avatar: 'https://cdn.invalid/private', messages: [raw('do not store')] }
  const line = {
    ...msg('1'),
    text: 'See https://youtu.be/abcdefghijk?si=private',
    image: 'https://cdn.invalid/image',
    links: ['https://instagram.com/reel/sample/?key=private', 'https://cdn.invalid/post'],
  }
  assert.deepEqual(await saveHistory(source, [line]), [line])
  const [record] = await listHistory()
  assert.deepEqual(record, { ...row, threadKey: key, unread: false })
  const [stored] = await loadHistory(record)
  assert.equal(stored.text, 'See https://www.youtube.com/watch?v=abcdefghijk')
  assert.deepEqual(stored.links, ['https://www.instagram.com/reel/sample/'])
  assert.equal(stored.image, undefined)
  assert.doesNotMatch(JSON.stringify(stored), /private|cdn.invalid/)
})

test('parallel older and newer captures preserve both sides, including disjoint dated windows', async () => {
  await clearHistory()
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((id, index) => ({
    ...msg(id),
    time: '09:0' + index,
  }))
  await saveHistory(row, [b, c, d])
  await Promise.all([saveHistory(row, [a, b]), saveHistory(row, [d, e])])
  const old = { ...msg('first'), time: '08:00' }
  assert.deepEqual(await saveHistory(row, [old]), [old, a, b, c, d, e])
  assert.deepEqual(await loadHistory(row, key), [old, a, b, c, d, e])
  const huge = Array.from({ length: 2600 }, (_, i) => msg(String(i)))
  await saveHistory(row, huge)
  assert.deepEqual(await loadHistory(row, key), huge.slice(-2500))
})

test('repeated ephemeral cards do not duplicate cached text and ID anchors fill gaps', async () => {
  await clearHistory()
  const [a, b, c] = ['1', '2', '3'].map((id) => msg(id))
  assert.deepEqual(mergeHistory([a, c], [a, b, c]), [a, b, c])
  const ig: ChatRow = { ...row, site: 'instagram' }
  const threadKey = '/direct/t/example'
  const window = [
    { ...raw('before'), threadKey },
    { ...raw(''), threadKey, image: 'https://cdn.invalid/signed' },
    { ...raw('after'), threadKey },
  ]
  await saveHistory(ig, window)
  assert.deepEqual(await saveHistory(ig, window), window)
  assert.deepEqual(await loadHistory(ig, threadKey), [window[0], window[2]])
})

test('opaque WhatsApp IDs keep earlier pages when the rendered window shrinks', async () => {
  await clearHistory()
  const page = (ids: string[]) =>
    ids.map((text) => ({
      ...raw(text),
      id: text.padStart(text === 'one' ? 32 : 22, '0'),
    }))
  const middle = await saveHistory(row, page(['two', 'three']))
  assert.ok(middle[0].threadKey)
  await Promise.all([
    saveHistory(row, page(['one', 'two'])),
    saveHistory(row, page(['three', 'four'])),
  ])
  const shrunk = await saveHistory(row, page(['three']))
  assert.deepEqual(
    shrunk.map((m) => m.text),
    ['one', 'two', 'three', 'four'],
  )
  assert.ok(shrunk.every((m) => m.threadKey === middle[0].threadKey))
  const other = await saveHistory(row, page(['different']))
  assert.notEqual(other[0].threadKey, middle[0].threadKey)
  await assert.rejects(saveHistory(row, page(['two', 'different'])))
  assert.equal((await listHistory()).length, 2)
  assert.deepEqual(await loadHistory(row, middle[0].threadKey), shrunk)
  await clearHistory()
  const reset = await saveHistory(row, page(['three']))
  assert.notEqual(reset[0].threadKey, middle[0].threadKey)
  assert.equal(reset.length, 1)
})
