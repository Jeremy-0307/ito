import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatTime, conversations, timeline, messageGroups } from '../src/conversations.ts'
import type { ChatRow } from '../src/direct.ts'
import { identity } from '../src/people.ts'
const wa: ChatRow = {
  site: 'whatsapp',
  name: 'Alex',
  time: '9:05 AM',
  preview: 'WA',
  unread: false,
}
const ig: ChatRow = { site: 'instagram', name: 'Alex', time: '3m', preview: 'IG', unread: false }
const x: ChatRow = {
  site: 'x',
  name: 'A',
  time: '1h',
  preview: 'X',
  unread: false,
  path: '/i/chat/1',
}
const now = new Date(2026, 9, 17, 12, 0).getTime()
test('only explicit links merge and the latest available source supplies the preview', () => {
  assert.equal(conversations([wa, ig, x], [], now).length, 3)
  const groups = [[identity(wa), identity(ig), identity(x)]]
  const [chat] = conversations([wa, ig, x], groups, now)
  assert.equal(chat.rows.length, 3)
  assert.equal(chat.latest, ig)
  assert.equal(chat.name, 'Alex')
  assert.equal(conversations([wa, wa, x], groups, now)[0].ambiguous, true)
  assert.equal(conversations([x], groups, now)[0].latest, x)
})
test('text is interleaved by time without inventing timestamps or reversing a thread', () => {
  const part = (row: ChatRow, text: string, time?: string) => ({
    row,
    line: { text, time, outgoing: false },
  })
  const parts = timeline(
    [
      [part(wa, 'WA1', '9:00 AM, 10/17/2026'), part(wa, 'WA2', '09:05')],
      [part(x, 'X1', '9:02 AM')],
      [part(ig, 'IG1'), part(ig, 'IG2', '9:04 AM')],
    ],
    now,
  )
  assert.deepEqual(
    parts.map((p) => p.line.text),
    ['WA1', 'X1', 'IG1', 'IG2', 'WA2'],
  )
  assert.equal(parts[2].line.time, undefined)
  assert.equal(chatTime('unknown', now), undefined)
  assert.equal(chatTime('12:00 PM', now), now)
})

test('one timeline groups nearby messages, marking changes of app, day or a five minute gap', () => {
  const msg = (row: ChatRow, time: string) => ({
    row,
    line: { time, text: 'text', outgoing: false },
  })
  const view = messageGroups(
    [
      msg(wa, '9:00 AM, 10/16/2026'),
      msg(wa, '9:02 AM, 10/16/2026'),
      msg(wa, '9:02 AM'),
      msg(ig, '9:03 AM'),
      msg(ig, '9:08 AM'),
    ],
    now,
  )
  assert.deepEqual(
    view.map((v) => v.marker),
    [true, false, true, true, true],
  )
  assert.deepEqual(
    view.map((v) => v.divider),
    ['Yesterday', '', 'Today', '', ''],
  )
  assert.equal(view[0].time, '09:00')
})

test('a completely undated service does not bury the latest timestamped reply', () => {
  const ordered = timeline(
    [
      [{ row: wa, line: { text: 'latest', time: '11:55', outgoing: false } }],
      [{ row: { ...ig, time: '' }, line: { text: 'undated', outgoing: true } }],
    ],
    now,
  )
  assert.equal(ordered.at(-1)?.line.text, 'latest')
  assert.equal(ordered[0].line.time, undefined)
})
