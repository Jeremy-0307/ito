import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { Script } from 'node:vm'
import { directList, selectedThread } from '../src/direct.ts'
import { matches, prepare, thread, toLibrary } from '../src/live.ts'
import { groupAccounts, identity, peopleFor, separate } from '../src/people.ts'
import { parseSnapshot } from '../src/snapshot.ts'

function fixture(url: string, body: string) {
  const window = new Window({
    url,
    settings: { enableJavaScriptEvaluation: false, enableImageFileLoading: false },
  })
  const { document, location, HTMLElement } = window
  document.body.innerHTML = body
  HTMLElement.prototype.checkVisibility = () => true
  HTMLElement.prototype.getBoundingClientRect = function () {
    return new window.DOMRect(
      this.hasAttribute('data-right') ? 340 : 0,
      10,
      this.matches('#main,[role=log],[role=group]') ? 500 : 120,
      72,
    )
  }
  const run = (fn: typeof directList | typeof selectedThread, ...args: unknown[]) =>
    new Script('(' + fn.toString() + ')(...args)').runInNewContext({
      window,
      document,
      location,
      args,
    })
  return { window, document, run }
}
test('Instagram separates the list from the selected thread and refuses ambiguous names', async () => {
  const row =
    '<div role="button" tabindex="0"><img><span dir="auto">Contact</span><span dir="auto">Hello</span><span dir="auto">2m</span></div>'
  const { window, document, run } = fixture(
    'https://www.instagram.com/direct/t/15/',
    '<main>' +
      row +
      '<h2>Contact</h2><div role="group"><div role="article"><div role="presentation"><span dir="auto" data-right>Sent</span></div></div></div></main>',
  )
  assert.equal(run(directList, 'instagram').rows[0].preview, 'Hello')
  assert.equal(run(selectedThread, 'instagram', { name: 'Other' }), null)
  const thread = run(selectedThread, 'instagram', { name: 'Contact' })
  assert.equal(thread[0].text, 'Sent')
  assert.equal(thread[0].outgoing, true)
  document.querySelector('main')!.insertAdjacentHTML('beforeend', row)
  assert.equal(run(directList, 'instagram', { name: 'Contact' }).opened, false)
  await window.close()
})
test('X Chat matches the active path and the label inside its open shadow root', async () => {
  const { window, document, run } = fixture(
    'https://x.com/i/chat/100-20',
    '<main><div></div></main>',
  )
  const root = document.querySelector('main div')!.attachShadow({ mode: 'open' })
  root.innerHTML =
    '<div role="listbox"><div><a role="option" href="/i/chat/100-20"></a><div>Contact</div><div>2h</div><div>Preview</div></div></div><div role="log"><div data-testid="message-1"><span>Contact</span><span>10:12</span><div data-testid="message-text-1">Received</div></div></div>'
  const row = run(directList, 'x').rows[0]
  assert.equal(row.name, 'Contact')
  assert.equal(row.preview, 'Preview')
  assert.equal(run(selectedThread, 'x', { ...row, path: '/i/chat/100-21' }), null)
  assert.equal(run(selectedThread, 'x', { ...row, name: 'Someone else' }), null)
  const line = run(selectedThread, 'x', row)[0]
  assert.equal(line.time, '10:12')
  assert.equal(line.text, 'Received')
  assert.equal(line.outgoing, false)
  await window.close()
})
test('WhatsApp verifies the current title and excludes the composer and unrelated text', async () => {
  const { window, run } = fixture(
    'https://web.whatsapp.com/',
    '<div id="main"><div data-testid="conversation-info-header-chat-title-name">Contact</div><div data-testid="conversation-panel-messages"><div role="row"><div data-pre-plain-text="[10:45] Contact: "><span data-testid="selectable-text">Hello</span></div></div></div><div contenteditable="true">Draft</div></div>',
  )
  assert.equal(run(selectedThread, 'whatsapp', { name: 'Other' }), null)
  const lines = run(selectedThread, 'whatsapp', { name: 'Contact' })
  assert.equal(lines.length, 1)
  assert.equal(lines[0].text, 'Hello')
  assert.equal(lines[0].time, '10:45')
  await window.close()
})
test('direct routes are separate from home feeds, requests and other windows', async (t) => {
  assert.equal(matches('x', 'https://x.com/i/chat', true), true)
  assert.equal(matches('x', 'https://x.com/i/chat/22', false), false)
  assert.equal(matches('instagram', 'https://www.instagram.com/direct/requests/', true), false)
  const created: unknown[] = []
  Object.assign(globalThis, {
    chrome: {
      tabs: {
        query: async () => [{ id: 1, url: 'https://web.whatsapp.com/', windowId: 4 }],
        create: async (x: unknown) => created.push(x),
        get: async () => ({ url: 'https://x.com/i/chat', windowId: 3 }),
      },
    },
  })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'chrome')
  })
  await prepare(true, 4)
  assert.deepEqual(created, [
    { url: 'https://www.instagram.com/direct/inbox/', windowId: 4, active: false },
    { url: 'https://x.com/i/chat', windowId: 4, active: false },
  ])
  assert.equal(await thread('x', { tab: 1, name: 'Contact' }, 4, true), null)
})
test('equal names stay separate until linked and local groups never include message bodies or media URLs', () => {
  const lib = toLibrary([
    { url: 'one', source: 'instagram', title: 'A', author: '@same' },
    { url: 'two', source: 'x', title: 'B', author: '@same' },
  ])
  const snap = parseSnapshot(
    JSON.stringify({
      instagramChats: [{ name: 'One', preview: 'Private', messages: [{ text: 'Sensitive' }] }],
      xChats: [{ name: 'One', preview: 'Private', path: '/i/chat/123' }],
    }),
  )
  const accounts = snap.inbox.chats.map(identity)
  assert.equal(snap.inbox.chats[0].messages?.length, 1)
  assert.equal(peopleFor(lib, [], accounts).length, 4)
  const [one, two] = peopleFor(lib, [], []).map((p) => p.accounts[0])
  const groups = groupAccounts(groupAccounts([], one, two), one, accounts[0])
  assert.equal(peopleFor(lib, groups, accounts)[0].items.length, 2)
  assert.equal(peopleFor(lib, groups, accounts).length, 2)
  assert.doesNotMatch(JSON.stringify(groups), /Private|Sensitive|preview|messages/)
  assert.equal(peopleFor(lib, separate(groups, one.id), accounts).length, 3)
  assert.equal(separate(separate(groups, one.id), two.id).length, 0)
})
