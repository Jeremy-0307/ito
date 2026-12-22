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

test('Instagram reads unlinked photos and captions, omitting protected and unrelated images', async () => {
  const cdn = 'https://scontent.cdninstagram.com/'
  const { window, document, run } = fixture(
    'https://www.instagram.com/direct/t/thread/',
    `<main><h2>Contact</h2><div role="group">
      <div role="article" data-item-id="one"><div role="button"><div>
        <img data-right src="${cdn}photo?token=1">
      </div></div></div>
      <div role="article" data-message-id="two">
        <img alt="Contact's profile picture" src="${cdn}profile">
        <div data-testid="quoted-message"><img src="${cdn}quoted"><span dir="auto">Quote</span></div>
        <div style="filter:blur(12px)"><img src="${cdn}blurred"></div>
        <img id="small" src="${cdn}small">
        <img src="https://images.fbcdn.net/attachment"><span dir="auto">Caption</span>
      </div>
      <div role="article"><div aria-label="View once"><img src="${cdn}once"></div></div>
      <div role="article"><div data-testid="media-spoiler"></div><img src="${cdn}sensitive"></div>
      <div role="article"><img src="https://scontent.cdninstagram.com.evil.example/other"></div>
      <div role="article"><img src="https://username@scontent.cdninstagram.com/private"></div>
      <div role="article" contenteditable="true"><img src="${cdn}draft"></div>
    </div></main>`,
  )
  document.querySelector('#small')!.getBoundingClientRect = () => new window.DOMRect(0, 0, 42, 42)
  const lines = run(selectedThread, 'instagram', { name: 'Contact' })
  assert.equal(lines.length, 2)
  assert.equal(lines[0].id, 'one')
  assert.equal(lines[0].text, '')
  assert.equal(lines[0].outgoing, true)
  assert.equal(lines[0].image, cdn + 'photo?token=1')
  assert.equal(lines[1].id, 'two')
  assert.equal(lines[1].text, 'Caption')
  assert.equal(lines[1].image, 'https://images.fbcdn.net/attachment')
  assert.equal(lines[1].images, undefined)
  await window.close()
})

test('X Chat keeps an image grid on its original post and a photo beside its caption once', async () => {
  const cdn = 'https://pbs.twimg.com/media/'
  const { window, document, run } = fixture('https://x.com/i/chat/1-2', '<main><div></div></main>')
  const root = document.querySelector('main div')!.attachShadow({ mode: 'open' })
  root.innerHTML = `<div role="listbox"><div><a role="option" href="/i/chat/1-2"></a><div>Contact</div></div></div>
    <div role="log"><div data-testid="message-group">
      <div data-testid="message-1"><span>Contact</span><span>12:06</span>
        <a href="/news/status/42?s=ignored"><div data-testid="post-media-grid">
          <div role="button"><img src="${cdn}a"></div>
          <div role="button"><img src="${cdn}b"></div>
          <img src="${cdn}b">
        </div></a>
      </div>
      <div data-testid="message-2">
        <div data-testid="message-image-2"><img src="${cdn}captioned"></div>
        <div data-testid="message-text-2">Look</div>
      </div>
      <div data-testid="message-3"><div role="button"><img src="${cdn}photo"></div></div>
      <div data-testid="message-4"><img src="https://pbs.twimg.com/profile_images/hidden"></div>
      <div data-testid="message-5"><img src="https://images.cdninstagram.com/wrong-site"></div>
      <img src="${cdn}outside">
    </div></div>`
  const lines = run(selectedThread, 'x', { name: 'Contact', path: '/i/chat/1-2' })
  assert.equal(lines.length, 3)
  assert.equal(lines[0].time, '12:06')
  assert.equal(lines[0].id, 'message-1')
  assert.deepEqual([...lines[0].links], ['https://x.com/news/status/42'])
  assert.equal(lines[0].image, cdn + 'a')
  assert.deepEqual([...lines[0].images], [cdn + 'a', cdn + 'b'])
  assert.equal(lines[1].id, 'message-2')
  assert.equal(lines[1].text, 'Look')
  assert.equal(lines[1].image, cdn + 'captioned')
  assert.equal(lines[2].text, '')
  assert.equal(lines[2].image, cdn + 'photo')
  await window.close()
})

test('WhatsApp reads a sibling image with its caption and an image-only row without a text block', async () => {
  const cdn = 'https://media.cdn.whatsapp.net/'
  const { window, run } = fixture(
    'https://web.whatsapp.com/',
    `<div id="main"><header><span title="Contact">Contact</span></header>
      <div data-testid="conversation-panel-messages">
        <div role="row" data-id="false_contact@test_1"><div class="message-in">
          <img src="${cdn}photo"><div data-pre-plain-text="[15:33] Contact: ">
            <span class="selectable-text">Caption</span>
          </div>
        </div></div>
        <div role="row"><div class="message-out" data-id="true_contact@test_2">
          <img src="${cdn}photo2"><span data-testid="msg-meta">15:34</span>
        </div></div>
        <div role="row"><span data-icon="view-once-image"></span><img src="${cdn}once"></div>
        <div role="row"><div data-testid="quoted-message"><img src="${cdn}quoted"></div></div>
        <div role="row"><img class="emoji" src="${cdn}emoji"></div>
      </div>
      <footer><img src="${cdn}draft"></footer>
    </div>`,
  )
  assert.equal(run(selectedThread, 'whatsapp', { name: 'Another' }), null)
  const lines = run(selectedThread, 'whatsapp', { name: 'Contact' })
  assert.equal(lines.length, 2)
  assert.equal(lines[0].id, 'false_contact@test_1')
  assert.equal(lines[0].text, 'Caption')
  assert.equal(lines[0].image, cdn + 'photo')
  assert.equal(lines[0].author, 'Contact')
  assert.equal(lines[1].id, 'true_contact@test_2')
  assert.equal(lines[1].threadKey, 'whatsapp/contact@test')
  assert.equal(lines[1].text, '')
  assert.equal(lines[1].time, '15:34')
  assert.equal(lines[1].outgoing, true)
  assert.equal(lines[1].image, cdn + 'photo2')
  await window.close()
})

test('local photos use only already-rendered pixels, bounded JPEGs and a per-page size budget', async () => {
  const blob = 'blob:https://web.whatsapp.com/'
  const row = (src: string, caption = '') => `<div class="message-in">
    <img src="${src}"><span class="selectable-text">${caption}</span></div>`
  const { window, document, run } = fixture(
    'https://web.whatsapp.com/',
    `<div id="main"><header><span title="Contact">Contact</span></header>
      ${Array.from({ length: 16 }, (_, i) => row(blob + i)).join('')}
      ${row(blob + 'tainted', 'Caption survives')}
      ${row(blob + 'loading')}
      ${row(blob + 'oversize')}
      ${row('blob:https://outside.example/test')}
      ${row('data:image/svg+xml;base64,PHN2Zz4=')}
      ${row('data:image/png;base64,AA==')}
    </div>`,
  )
  for (const img of document.querySelectorAll('img')) {
    Object.defineProperties(img, {
      complete: { value: !img.src.endsWith('loading') },
      naturalWidth: { value: 2048 },
      naturalHeight: { value: 1024 },
    })
  }
  const drawn: string[] = []
  const jpeg = 'data:image/jpeg;base64,/9j/' + 'A'.repeat(245000)
  Object.assign(window.HTMLCanvasElement.prototype, {
    getContext: () => ({
      drawImage(img: { src: string }, _x: number, _y: number, width: number, height: number) {
        drawn.push(img.src)
        if (img.src.endsWith('tainted')) throw Error('Drawing disallowed')
        assert.ok(width <= 1024 && height === width / 2)
      },
    }),
    toDataURL: () => (drawn.at(-1)?.endsWith('oversize') ? jpeg + 'B'.repeat(120000) : jpeg),
  })
  const lines = run(selectedThread, 'whatsapp', { name: 'Contact' })
  assert.ok(lines.length > 2 && lines.length < 17)
  assert.equal(lines.at(-1).image, jpeg)
  assert.equal(lines.at(-2).text, 'Caption survives')
  assert.equal(lines.at(-2).image, undefined)
  assert.equal(drawn.filter((src) => src.endsWith('oversize')).length, 2)
  assert.ok(drawn.every((src) => src.startsWith(blob) || src === 'data:image/png;base64,AA=='))
  assert.ok(!drawn.some((src) => src.endsWith('loading')))
  const json = JSON.stringify(lines)
  assert.ok(json.length < 3_000_000)
  assert.doesNotMatch(json, /blob:|image\/png|image\/svg|outside.example/)
  await window.close()
})

test('WhatsApp image-only history keeps stable IDs and rejects images from another chat', async () => {
  const row = (
    id: string,
    peer = 'contact',
  ) => `<div class="message-in" data-id="false_${peer}@test_${id}">
    <div role="row"><img src="https://media.cdn.whatsapp.net/${id}"></div>
  </div>`
  const { window, document, run } = fixture(
    'https://web.whatsapp.com/',
    `<div id="main"><header><span title="Contact">Contact</span></header>
      <div data-testid="conversation-panel-messages">${row('one')}${row('two')}</div>
    </div>`,
  )
  const target = { name: 'Contact', older: true, before: 'false_contact@test_two' }
  const lines = await run(selectedThread, 'whatsapp', target)
  assert.equal(lines.length, 2)
  assert.equal(lines[0].id, 'false_contact@test_one')
  assert.equal(lines[0].image, 'https://media.cdn.whatsapp.net/one')
  document
    .querySelector('[data-testid=conversation-panel-messages]')!
    .insertAdjacentHTML('afterbegin', row('other', 'elsewhere'))
  assert.equal(await run(selectedThread, 'whatsapp', target), null)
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

function instagramRow(body: string) {
  return `<div role="group"><div role="article"><span dir="auto">${body}</span></div></div>`
}

test('Instagram pages ID-less rendered rows with overlap, without repeating the most recent page', async () => {
  const { window, run } = fixture(
    'https://www.instagram.com/direct/t/15/',
    '<main><h2>Contact</h2>' +
      Array.from({ length: 200 }, (_, i) => instagramRow('message ' + i)).join('') +
      '</main>',
  )
  const target = { name: 'Contact', threadKey: '/direct/t/15', older: true }
  const first = run(selectedThread, 'instagram', { name: 'Contact' })
  assert.equal(first.length, 100)
  assert.equal(first[0].text, 'message 100')
  const older = await run(selectedThread, 'instagram', { ...target, loaded: first.length })
  assert.ok(older.length <= 100)
  const cut = older.findIndex((m: { text: string }) => m.text === first[0].text)
  assert.ok(cut > 0)
  const oldest = await run(selectedThread, 'instagram', { ...target, loaded: first.length + cut })
  assert.equal(oldest[0].text, 'message 0')
  assert.equal(oldest[0].threadKey, target.threadKey)
  assert.ok(oldest.some((line: { text: string }) => line.text === older[0].text))
  assert.equal((await run(selectedThread, 'instagram', { ...target, loaded: 200 })).length, 0)
  await window.close()
})

test('Instagram reads a reversed panel by a unique sequence and stops if a same-name thread changes', async () => {
  const { window, document, run } = fixture(
    'https://www.instagram.com/direct/t/15/',
    '<main><h2>Contact</h2><div id="messages" style="overflow-y:scroll;display:flex;flex-direction:column-reverse">' +
      ['ok', 'ok', 'end'].map(instagramRow).join('') +
      '</div></main>',
  )
  const panel = document.querySelector('#messages')!
  let scrolls = 0
  Object.defineProperties(panel, {
    clientHeight: { value: 740 },
    scrollHeight: { value: 3000 },
    scrollTop: {
      get: () => 0,
      set: (value: number) => {
        assert.ok(value < 0)
        scrolls++
        if (scrolls === 1) panel.insertAdjacentHTML('afterbegin', instagramRow('older'))
        else window.history.replaceState(null, '', '/direct/t/16/')
      },
    },
  })
  const target = { name: 'Contact', older: true, threadKey: '/direct/t/15' }
  assert.equal(
    await run(selectedThread, 'instagram', { ...target, threadKey: '/direct/t/16' }),
    null,
  )
  assert.equal(await run(selectedThread, 'instagram', { ...target, before: 'unknown' }), null)
  assert.equal(await run(selectedThread, 'instagram', { ...target, name: 'Other' }), null)
  assert.equal(scrolls, 0)
  const page = await run(selectedThread, 'instagram', target)
  assert.equal(scrolls, 1)
  assert.deepEqual(
    [...page].map((m) => m.text),
    ['older', 'ok', 'ok', 'end'],
  )
  assert.equal(await run(selectedThread, 'instagram', target), null)
  assert.equal(scrolls, 2)
  await window.close()
})

test('X loads older history only inside the verified open shadow log and checks the label again', async () => {
  const { window, document, run } = fixture(
    'https://x.com/i/chat/10-20',
    '<main><div></div></main>',
  )
  const root = document.querySelector('main div')!.attachShadow({ mode: 'open' })
  const message = (id: number) =>
    `<div data-testid="message-${id}"><span>Contact</span><span>11:00</span><div data-testid="message-text-${id}">Reply</div></div>`
  root.innerHTML =
    '<div role="listbox"><div><a href="/i/chat/10-20" role="option"></a><div id="title">Contact</div></div></div><div role="log" style="overflow-y:auto">' +
    message(1) +
    message(2) +
    '</div>'
  const log = root.querySelector('[role=log]')!
  let scrolls = 0
  Object.defineProperties(log, {
    clientHeight: { value: 800 },
    scrollHeight: { value: 13000 },
    scrollTop: {
      get: () => 12200,
      set: (value: number) => {
        assert.ok(value < 12200)
        scrolls++
        if (scrolls === 1) log.insertAdjacentHTML('afterbegin', message(0))
        else root.querySelector('#title')!.textContent = 'Other'
      },
    },
  })
  const target = {
    name: 'Contact',
    path: '/i/chat/10-20',
    threadKey: '/i/chat/10-20',
    older: true,
    before: 'message-1',
  }
  assert.equal(await run(selectedThread, 'x', { ...target, path: '/i/chat/other' }), null)
  assert.equal(await run(selectedThread, 'x', { ...target, threadKey: '/i/chat/other' }), null)
  assert.equal(scrolls, 0)
  const page = await run(selectedThread, 'x', target)
  assert.deepEqual(
    [...page].map((m) => m.id),
    ['message-0', 'message-1', 'message-2'],
  )
  assert.equal(page[0].threadKey, target.path)
  assert.equal(scrolls, 1)
  assert.equal(await run(selectedThread, 'x', { ...target, before: 'message-0' }), null)
  assert.equal(scrolls, 2)
  await window.close()
})

test('an attachment-only Instagram page scrolls just the reversed conversation, never its inbox', async () => {
  const { window, document, run } = fixture(
    'https://www.instagram.com/direct/t/thread/',
    '<main><h2>Contact</h2><div role="navigation"><div id="inbox" style="overflow-y:scroll;flex-direction:column-reverse"></div></div><div id="panel" style="overflow-y:scroll;flex-direction:column-reverse"></div></main>',
  )
  const target = { name: 'Contact', threadKey: '/direct/t/thread', older: true }
  const panel = document.querySelector('#panel')!
  const inbox = document.querySelector('#inbox')!
  for (const el of [panel, inbox]) {
    Object.defineProperties(el, {
      clientHeight: { value: 640 },
      scrollHeight: { value: 2360 },
      scrollTop: {
        get: () => 0,
        set: (value: number) => {
          assert.ok(value < 0)
          assert.equal(el, panel)
          panel.insertAdjacentHTML('afterbegin', instagramRow('Earlier'))
        },
      },
    })
  }
  assert.equal(run(selectedThread, 'instagram', { name: 'Contact' }).length, 0)
  assert.equal((await run(selectedThread, 'instagram', target))[0].text, 'Earlier')
  await window.close()
})

test('Instagram distinguishes same-author cards and accepts recycled image signatures only on a matching path', async () => {
  const card = (id: string, token: string) =>
    `<div role="group"><div role="article"><a href="/author/"><span dir="auto">Author</span></a><img src="https://images.cdninstagram.com/${id}?key=${token}"></div></div>`
  const { window, document, run } = fixture(
    'https://www.instagram.com/direct/t/thread/',
    '<main><h2>Contact</h2><div id="panel" style="overflow-y:scroll;flex-direction:column-reverse">' +
      card('one', 'a') +
      card('two', 'b') +
      '</div></main>',
  )
  const panel = document.querySelector('#panel')!
  Object.defineProperties(panel, {
    clientHeight: { value: 640 },
    scrollHeight: { value: 2360 },
    scrollTop: {
      get: () => 0,
      set: () => {
        panel.innerHTML = card('older', 'a') + card('one', 'c')
      },
    },
  })
  const page = await run(selectedThread, 'instagram', {
    name: 'Contact',
    threadKey: '/direct/t/thread',
    older: true,
  })
  assert.deepEqual(
    [...page].map((m) => new URL(m.image).pathname),
    ['/older', '/one'],
  )
  await window.close()
})

test('X captures a verified previous page even when its virtual log snaps back before a timer tick', async () => {
  const message = (id: string) =>
    `<div data-testid="message-${id}"><div data-testid="message-text-${id}">${id}</div></div>`
  const { window, document, run } = fixture(
    'https://x.com/i/chat/1-2',
    '<main><div role="listbox"><div><a href="/i/chat/1-2" role="option"></a><div>Name</div></div></div><div role="log" style="overflow-y:auto">' +
      message('now') +
      '</div></main>',
  )
  const log = document.querySelector('[role=log]')!
  Object.defineProperties(log, {
    clientHeight: { value: 800 },
    scrollHeight: { value: 6000 },
    scrollTop: {
      get: () => 5200,
      set: () => {
        window.setTimeout(() => log.insertAdjacentHTML('afterbegin', message('older')), 10)
        window.setTimeout(() => log.firstElementChild?.remove(), 100)
      },
    },
  })
  const page = await run(selectedThread, 'x', {
    name: 'Name',
    path: '/i/chat/1-2',
    older: true,
    before: 'message-now',
  })
  assert.deepEqual(
    [...page].map((m) => m.text),
    ['older', 'now'],
  )
  await window.close()
})

test('a second X request can find the saved oldest ID beyond a recycled window', async () => {
  const message = (id: number) =>
    `<div data-testid="message-${id}"><div data-testid="message-text-${id}">${id}</div></div>`
  const { window, document, run } = fixture(
    'https://x.com/i/chat/1-2',
    '<main><div role="listbox"><div><a href="/i/chat/1-2" role="option"></a><div>Name</div></div></div><div role="log" style="overflow-y:auto">' +
      message(4) +
      message(5) +
      '</div></main>',
  )
  const log = document.querySelector('[role=log]')!
  let top = 5000
  let first = 4
  Object.defineProperties(log, {
    clientHeight: { value: 800 },
    scrollHeight: { value: 6000 },
    scrollTop: {
      get: () => top,
      set: (value) => {
        assert.ok(value < top)
        top = value
        first--
        window.setTimeout(() => {
          log.innerHTML = message(first) + message(first + 1) + message(first + 2)
        }, 5)
      },
    },
  })
  const page = await run(selectedThread, 'x', {
    name: 'Name',
    path: '/i/chat/1-2',
    threadKey: '/i/chat/1-2',
    older: true,
    before: 'message-2',
    loaded: 4,
  })
  assert.deepEqual(
    [...page].map((m) => m.text),
    ['1', '2', '3'],
  )
  await window.close()
})

test('X retries an interrupted position when the provider snaps to the bottom during a page change', async () => {
  const message = (id: number) =>
    `<div data-testid="message-${id}"><div data-testid="message-text-${id}">${id}</div></div>`
  const { window, document, run } = fixture(
    'https://x.com/i/chat/1-2',
    '<main><div role="listbox"><div><a href="/i/chat/1-2" role="option"></a><div>Name</div></div></div><div role="log" style="overflow-y:auto">' +
      message(4) +
      message(5) +
      '</div></main>',
  )
  const log = document.querySelector('[role=log]')!
  let moves = 0,
    top = 5000
  Object.defineProperties(log, {
    clientHeight: { value: 800 },
    scrollHeight: { value: 5800 },
    scrollTop: {
      get: () => top,
      set: (value) => {
        top = value
        moves++
        if (moves === 1) log.innerHTML = message(3) + message(4)
        else if (moves === 2) top = 5000
        else log.innerHTML = message(1) + message(2) + message(3)
      },
    },
  })
  const page = await run(selectedThread, 'x', {
    name: 'Name',
    path: '/i/chat/1-2',
    threadKey: '/i/chat/1-2',
    older: true,
    before: 'message-2',
    loaded: 4,
  })
  assert.deepEqual(
    [...page].map((m) => m.text),
    ['1', '2', '3'],
  )
  assert.equal(moves, 3)
  await window.close()
})
