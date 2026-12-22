import assert from 'node:assert/strict'
import test from 'node:test'
import { conversations } from '../src/conversations.ts'
import type { ChatRow } from '../src/direct.ts'
import { inboxDirectory } from '../src/inboxDirectory.ts'
import { identity } from '../src/people.ts'

const live: ChatRow = {
  site: 'whatsapp',
  name: 'Local',
  preview: 'Current message',
  time: '10:01',
  unread: true,
}
const other = { ...live, name: 'Away', preview: 'Scanned message' }

test('live previews win over scans, and neither inherits a saved key or message by name', () => {
  const scan = [{ ...live, preview: 'Old preview' }, other]
  const stored = [live, other, { ...other, name: 'Offline' }].map((row, i) => ({
    ...row,
    preview: 'Saved preview',
    threadKey: 'chat-' + i,
  }))
  const rows = inboxDirectory([live], scan, stored)
  assert.deepEqual(rows, [live, { ...other, indexed: true }, { ...stored[2], cached: true }])
  assert.equal('indexed' in other, false)
  assert.equal('cached' in stored[2], false)
})

test('same-title saved or visible WhatsApp chats remain ambiguous for the resolver', () => {
  const stored = ['one', 'two'].map((threadKey) => ({ ...live, threadKey }))
  for (const rows of [
    inboxDirectory([], [], stored),
    inboxDirectory([live, { ...live, preview: 'Other chat' }], [live], stored),
  ]) {
    assert.equal(rows.length, 2)
    assert.equal(conversations(rows, [])[0].ambiguous, true)
  }
})

test('only configured links merge matching names across live, scanned and saved accounts', () => {
  const ig: ChatRow = { ...live, site: 'instagram', threadKey: '/direct/t/123' }
  const x: ChatRow = { ...live, site: 'x', path: '/i/chat/1' }
  const alt = { ...x, path: '/i/chat/2' }
  const rows = inboxDirectory([x], [live], [ig, alt])
  assert.equal(conversations(rows, []).length, 4)
  const linked = [identity(live), identity(ig), identity(x)]
  const groups = conversations(rows, [linked])
  assert.equal(groups.length, 2)
  const chat = groups.find((g) => g.id === linked[0].id)!
  assert.equal(chat.ambiguous, false)
  assert.deepEqual(chat.rows, [x, { ...live, indexed: true }, { ...ig, cached: true }])
})
