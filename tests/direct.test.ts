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
      '<h2>Contact</h2><div role="group"><div role="article" data-message-id="ig-1"><div role="presentation"><span dir="auto" data-right>Sent</span></div></div></div></main>',
  )
  assert.equal(run(directList, 'instagram').rows[0].preview, 'Hello')
  assert.equal(run(selectedThread, 'instagram', { name: 'Other' }), null)
  const thread = run(selectedThread, 'instagram', { name: 'Contact' })
  assert.equal(thread[0].text, 'Sent')
  assert.equal(thread[0].threadKey, '/direct/t/15')
  assert.equal(thread[0].id, 'ig-1')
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
  assert.equal(line.threadKey, '/i/chat/100-20')
  assert.equal(line.id, 'message-1')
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

test('Instagram shares with just a linked image stay in their message and omit tracking or hidden links', async () => {
  const { window, run } = fixture(
    'https://www.instagram.com/direct/t/15/',
    '<main><h2>Contact</h2><div role="group"><div role="article"><a href="/reel/media/?igsh=abc"><img></a><a hidden href="/p/hidden/">Hidden</a><a href="/direct/t/15/">Inbox</a></div></div></main>',
  )
  const lines = run(selectedThread, 'instagram', { name: 'Contact' })
  assert.equal(lines.length, 1)
  assert.equal(lines[0].text, '')
  assert.deepEqual([...lines[0].links], ['https://www.instagram.com/reel/media/'])
  await window.close()
})

test('X card shares and messages keep their original order without duplicate links', async () => {
  const { window, run } = fixture(
    'https://x.com/i/chat/100-20',
    '<main><div role="listbox"><div><a role="option" href="/i/chat/100-20"></a><div>Contact</div></div></div><div role="log"><div data-testid="message-1"><a href="/news/status/42?s=ignored"><img></a></div><div data-testid="message-2"><div data-testid="message-text-2">Look</div><a href="https://www.youtube.com/watch?v=abcdefghijk&list=WL">watch</a></div></div></main>',
  )
  const lines = run(selectedThread, 'x', { name: 'Contact', path: '/i/chat/100-20' })
  assert.equal(lines.length, 2)
  assert.equal(lines[0].links[0], 'https://x.com/news/status/42')
  assert.equal(lines[1].text, 'Look')
  assert.equal(lines[1].links[0], 'https://www.youtube.com/watch?v=abcdefghijk')
  await window.close()
})

test('Instagram shared cards use only large, visible service thumbnails', async () => {
  const { window, document, run } = fixture(
    'https://www.instagram.com/direct/t/15/',
    '<main><h2>Contact</h2><div role="group"><div role="article"><a href="/author/">Author</a><img hidden src="https://images.cdninstagram.com/hidden"><img src="https://example.org/not-a-post"><img src="https://images.cdninstagram.com/shared"></div></div></main>',
  )
  for (const img of document.querySelectorAll('img'))
    img.getBoundingClientRect = () => new window.DOMRect(0, 0, 200, 355)
  const messages = run(selectedThread, 'instagram', { name: 'Contact' })
  assert.equal(messages.length, 1)
  assert.equal(messages[0].image, 'https://images.cdninstagram.com/shared')
  await window.close()
})

test('WhatsApp includes replies once even when a quote precedes each reply', async () => {
  const { window, run } = fixture(
    'https://web.whatsapp.com/',
    `
    <div id="main">
      <header><span title="Contact">Contact</span></header>
      <div data-testid="conversation-panel-messages">
        <div role="row"><div class="message-out"><div data-pre-plain-text="[10:44] You: ">
          <div data-testid="quoted-message"><span class="selectable-text">Old text</span></div>
          <span class="selectable-text">First reply</span>
        </div></div></div>
        <div role="row"><span data-icon="tail-in"></span><div data-pre-plain-text="[10:45] Contact: ">
          <div data-testid="quoted-message">
            <span data-testid="selectable-text"><a href="https://www.instagram.com/p/abc/">Old link</a></span>
          </div>
          <span hidden class="selectable-text">Hidden</span>
          <span data-right data-testid="selectable-text">Next reply</span>
        </div></div>
        <div role="row"><div data-pre-plain-text="[10:46] Contact: ">
          <div data-testid="quoted-message"><span class="selectable-text">Quote only</span></div>
        </div></div>
      </div>
    </div>`,
  )
  const lines = run(selectedThread, 'whatsapp', { name: 'Contact' })
  assert.equal(lines.length, 2)
  assert.equal(lines[0].outgoing, true)
  assert.equal(lines[0].text, 'First reply')
  assert.equal(lines[1].text, 'Next reply')
  assert.equal(lines[1].time, '10:45')
  assert.equal(lines[1].outgoing, false)
  assert.equal(lines[1].links, undefined)
  await window.close()
})

test('a short reply inside an outgoing wide quote inherits the full bubble alignment', async () => {
  const { window, run } = fixture(
    'https://web.whatsapp.com/',
    `
    <div id="main">
      <header><span title="Contact">Contact</span></header>
      <div data-testid="conversation-panel-messages">
        <div role="row"><div data-right data-pre-plain-text="[10:45] You: ">
          <div data-testid="quoted-message"><span class="selectable-text">Wide excerpt</span></div>
          <span class="selectable-text">OK</span>
        </div></div>
      </div>
    </div>`,
  )
  const lines = run(selectedThread, 'whatsapp', { name: 'Contact' })
  assert.equal(lines.length, 1)
  assert.equal(lines[0].text, 'OK')
  assert.equal(lines[0].outgoing, true)
  await window.close()
})

function waMessage(id: number, peer = 'fixture') {
  return `<div role="row" data-id="false_${peer}@test_${id}">
    <div data-pre-plain-text="[10:00] Contact: ">
      <span class="selectable-text">Repeated text</span>
    </div>
  </div>`
}

function waHistory(count: number) {
  return fixture(
    'https://web.whatsapp.com/',
    `<div id="main">
      <header><span title="Contact">Contact</span></header>
      <div data-testid="conversation-panel-messages" style="overflow-y:auto">
        ${Array.from({ length: count }, (_, i) => waMessage(i + 1)).join('')}
      </div>
    </div>`,
  )
}

test('WhatsApp pages rendered messages before a stable ID, with overlap and no guessed joins', async () => {
  const { window, document, run } = waHistory(107)
  const read = (before?: string) =>
    run(selectedThread, 'whatsapp', { name: 'Contact', older: true, before })
  const current = run(selectedThread, 'whatsapp', { name: 'Contact' })
  assert.equal(current.length, 100)
  assert.equal(current[0].id, 'false_fixture@test_8')
  assert.equal(current[0].threadKey, 'whatsapp/fixture@test')
  const older = await read(current[0].id)
  assert.equal(older.length, 10)
  assert.equal(older[0].id, 'false_fixture@test_1')
  assert.equal(older[7].id, current[0].id)
  assert.equal((await read(older[0].id)).length, 0)
  assert.equal(await read('unknown'), null)
  const panel = document.querySelector('[data-testid=conversation-panel-messages]')!
  panel.insertAdjacentHTML('afterbegin', waMessage(1))
  assert.equal(await read(older[0].id), null)
  panel.insertAdjacentHTML('afterbegin', waMessage(1, 'other'))
  assert.equal(await read(current[0].id), null)
  await window.close()
})

test('only explicit paging scrolls the WhatsApp message pane and rechecks the title', async () => {
  const { window, document, run } = waHistory(2)
  const panel = document.querySelector('[data-testid=conversation-panel-messages]')!
  let scrolls = 0
  Object.defineProperties(panel, {
    clientHeight: { value: 200 },
    scrollHeight: { value: 600 },
    scrollTop: {
      get: () => 400,
      set: (value: number) => {
        assert.ok(value < 400)
        scrolls++
        if (scrolls === 1) panel.insertAdjacentHTML('afterbegin', waMessage(0))
        else document.querySelector('header span')!.textContent = 'Someone else'
      },
    },
  })
  const current = run(selectedThread, 'whatsapp', { name: 'Contact' })
  const read = (name: string, before: string) =>
    run(selectedThread, 'whatsapp', { name, before, older: true })
  assert.equal(await read('Other', current[0].id), null)
  assert.equal(await read('Contact', 'stale'), null)
  assert.equal(scrolls, 0)
  const older = await read('Contact', current[0].id)
  assert.equal(scrolls, 1)
  assert.equal(older[0].id, 'false_fixture@test_0')
  assert.equal(older[1].id, current[0].id)
  assert.equal(await read('Contact', older[0].id), null)
  assert.equal(scrolls, 2)
  await window.close()
})

test('WhatsApp never joins duplicate text without IDs or sends history to another service', async () => {
  const { window, document, run } = waHistory(2)
  for (const item of document.querySelectorAll('[data-id]')) item.removeAttribute('data-id')
  const target = { name: 'Contact', older: true }
  assert.equal(await run(selectedThread, 'whatsapp', target), null)
  assert.equal(await run(selectedThread, 'instagram', target), null)
  assert.equal(await run(selectedThread, 'x', target), null)
  await window.close()
})
