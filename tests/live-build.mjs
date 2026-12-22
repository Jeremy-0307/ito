// Exercise the actual compiled React application and the functions Chrome will
// serialize, without opening any accounts or requesting any media.
import 'fake-indexeddb/auto'
import { createHash } from 'node:crypto'
import { connectorId } from '../src/connectorId.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import { Script } from 'node:vm'
import { Window } from 'happy-dom'

const bundle = readFileSync('dist/index.html', 'utf8').match(/src="([^"]+\.js)"/)[1]
const sessions = []
function page(url, html) {
  const win = new Window({
    url,
    settings: { enableJavaScriptEvaluation: false, enableImageFileLoading: false },
  })
  sessions.push(win)
  win.document.body.innerHTML = html
  return win
}
const app = page('http://127.0.0.1:4197/#feed', '<div id="root"></div>')
const { document } = app
const source = [
  page(
    'https://www.instagram.com/',
    '<article><a href="/author/"></a><a href="/p/id/"></a><span dir="auto"><span dir="auto">Caption</span></span></article>',
  ),
  page(
    'https://x.com/home',
    '<article><a href="/writer/status/123"></a><div lang="en">Post</div></article>',
  ),
  page(
    'https://www.youtube.com/playlist?list=WL',
    '<ytd-playlist-video-renderer><a id="video-title" href="/watch?v=abcdefghijk">Title</a></ytd-playlist-video-renderer>',
  ),
  page(
    'https://web.whatsapp.com/',
    '<div id="pane-side"><div role="row"><div tabindex="0" role="gridcell"><div tabindex="-1"><div role="gridcell"><span dir="auto" title="Contact">Contact</span><div>10:00</div></div><span title="Private">Private</span></div></div></div></div>',
  ),
]
const wa = source[3]
wa.document.body.insertAdjacentHTML(
  'beforeend',
  '<div id="main"><div data-testid="conversation-info-header-chat-title-name">Contact</div><div data-testid="conversation-panel-messages"><div role="row" data-id="false_fixture@test_2"><div data-pre-plain-text="[10:45] Contact: "><div data-testid="quoted-message"><span class="selectable-text">Earlier</span></div><span data-testid="selectable-text">WA body</span></div></div></div></div>',
)
source.push(
  page(
    'https://www.instagram.com/direct/t/234/',
    '<main><div role="button" tabindex="0"><img><span dir="auto">IG</span><span dir="auto">Instagram preview</span><span dir="auto">5m</span></div><h2>IG</h2><div role="group"><div role="article"><div dir="auto">IG body</div><a href="/reel/AbC/?igsh=unused"><img></a></div></div></main>',
  ),
)
source.push(
  page(
    'https://x.com/i/chat/111-222',
    '<main><div role="listbox"><div><a role="option" href="/i/chat/111-222"></a><div>Contact</div><div>10m</div><div>X preview</div></div></div><div role="log"><div data-testid="message-abc"><span>Contact</span><span>11:10</span><div data-testid="message-text-abc">X body</div></div></div></main>',
  ),
)
for (const tab of source.slice(4)) {
  tab.HTMLElement.prototype.getBoundingClientRect = () => new tab.DOMRect(10, 10, 180, 72)
  tab.HTMLElement.prototype.checkVisibility = () => true
}

wa.HTMLElement.prototype.getBoundingClientRect = () => new wa.DOMRect(0, 0, 100, 72)
wa.HTMLElement.prototype.checkVisibility = () => true
const calls = []
const tabs = source.map((win, id) => ({ url: win.location.href, id, windowId: 11 }))
const api = {
  tabs: {
    get: async (id) => tabs[id],
    query: async ({ url }) => tabs.filter((t) => t.url.startsWith(url.slice(0, -1))),
  },
  scripting: {
    executeScript: async ({ target: { tabId }, func, args = [] }) => {
      calls.push(tabId)
      const window = source[tabId]
      const { document, location, HTMLElement } = window
      const result = new Script('(' + func.toString() + ')(...args)').runInNewContext({
        args,
        window,
        document,
        location,
        HTMLElement,
        URL,
        URLSearchParams,
      })
      return [{ result: structuredClone(await result) }]
    },
  },
}
for (const name of [
  'document',
  'window',
  'navigator',
  'location',
  'localStorage',
  'MutationObserver',
  'HTMLElement',
  'FormData',
  'Node',
  'HTMLIFrameElement',
  'Element',
  'Event',
  'CustomEvent',
]) {
  Object.defineProperty(globalThis, name, { configurable: true, value: app[name] })
}
const manifest = JSON.parse(readFileSync('dist-live/manifest.json', 'utf8'))
const keyHash = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex')
const expected = Array.from(keyHash.slice(0, 32), (digit) =>
  String.fromCharCode(97 + parseInt(digit, 16)),
).join('')
assert.equal(connectorId, expected)
let external
api.action = { onClicked: { addListener() {} } }
api.runtime = {
  onMessageExternal: {
    addListener(handler) {
      external = handler
    },
  },
}
const code = readFileSync('dist-live/' + manifest.background.service_worker, 'utf8')
new Script(code).runInNewContext({ chrome: api, URL, URLSearchParams, setTimeout })
const sender = () => ({
  tab: { windowId: 11, active: true, incognito: false },
  origin: app.location.origin,
  url: app.location.href,
  frameId: 0,
})
for (const patch of [
  { url: 'http://127.0.0.1:5173/' },
  { origin: 'http://example.org' },
  { frameId: 1 },
  { tab: { windowId: 11, active: true, incognito: true } },
  { tab: { windowId: 11, active: false } },
]) {
  const answer = await new Promise((resolve) =>
    external({ action: 'read', inbox: false }, { ...sender(), ...patch }, resolve),
  )
  assert.equal(answer.ok, false)
}
assert.equal(
  (await new Promise((resolve) => external({ action: 'read', inbox: true }, sender(), resolve))).ok,
  false,
)
assert.equal(calls.length, 0)
const other = await new Promise((resolve) =>
  external(
    { action: 'read', inbox: false },
    { ...sender(), tab: { windowId: 9, active: true } },
    resolve,
  ),
)
assert.equal(other.value.library.entries.length, 0)
assert.equal(calls.length, 0)
// Only an active inbox may page an already-selected thread.
assert.equal(manifest.version, '0.7.1')
const historyRequest = {
  action: 'older-thread',
  site: 'whatsapp',
  chat: { name: 'Contact', tab: 3 },
  before: 'false_fixture@test_2',
}
const inboxSender = { ...sender(), url: 'http://127.0.0.1:4197/#messages' }
const history = (patch = {}, from = inboxSender) =>
  new Promise((resolve) => external({ ...historyRequest, ...patch }, from, resolve))
assert.equal((await history({}, sender())).ok, false)
assert.equal((await history({ site: 'instagram' })).ok, false)
assert.equal((await history({ before: 1 })).ok, false)
assert.equal((await history({ chat: undefined })).ok, false)
assert.equal(
  (await history({}, { ...inboxSender, tab: { active: true, windowId: 9 } })).value,
  null,
)
assert.equal(calls.length, 0)
const panel = wa.document.querySelector('[data-testid=conversation-panel-messages]')
panel.insertAdjacentHTML(
  'afterbegin',
  '<div role="row" data-id="false_fixture@test_1"><div data-pre-plain-text="[10:44] Contact: "><span class="selectable-text">Earlier message</span></div></div>',
)
const pageResult = await history()
assert.equal(pageResult.ok, true)
assert.deepEqual(
  pageResult.value.map((line) => line.text),
  ['Earlier message', 'WA body'],
)
assert.equal(pageResult.value[0].threadKey, 'whatsapp/fixture@test')
assert.deepEqual(calls, [3])
panel.firstElementChild.remove()
calls.length = 0

// Exercise the built service worker's allowlist and the injected list
// readers. A feed, another service or a different window must not be read.
const indexChats = (site, tab, from = inboxSender) =>
  new Promise((resolve) => external({ action: 'index-chats', site, tab }, from, resolve))
const otherWindow = { ...inboxSender, tab: { active: true, windowId: 9 } }
assert.equal((await indexChats('youtube', 2)).ok, false)
assert.equal((await indexChats('instagram', 4, sender())).ok, false)
assert.equal((await indexChats('x', 4)).value, null)
assert.equal((await indexChats('instagram', 0)).value, null)
assert.equal((await indexChats('x', 5, otherWindow)).value, null)
const igPage = {
  site: 'instagram',
  chat: { name: 'IG', tab: 4 },
  loaded: 1,
  threadKey: '/direct/t/234',
  before: undefined,
}
const xPage = {
  site: 'x',
  chat: { name: 'Contact', tab: 5, path: '/i/chat/111-222' },
  loaded: 1,
  threadKey: '/i/chat/111-222',
  before: 'message-abc',
}
for (const request of [igPage, xPage]) {
  assert.equal((await history({ ...request, threadKey: undefined })).ok, false)
  assert.equal((await history(request, otherWindow)).value, null)
  for (const loaded of [-1, 1.25, '1', 2501]) {
    assert.equal((await history({ ...request, loaded })).ok, false)
  }
}
assert.equal((await history({ ...xPage, threadKey: '/i/chat/other' })).ok, false)
assert.equal((await history({ ...igPage, threadKey: '/direct/inbox/' })).ok, false)
assert.deepEqual(calls, [])

const igList = await indexChats('instagram', 4)
const xList = await indexChats('x', 5)
assert.deepEqual(
  igList.value.map(({ site, name, preview }) => [site, name, preview]),
  [['instagram', 'IG', 'Instagram preview']],
)
assert.deepEqual(
  xList.value.map(({ site, name, path }) => [site, name, path]),
  [['x', 'Contact', xPage.chat.path]],
)
assert.deepEqual(calls, [4, 5])

// The real Instagram panel may only expose a sequence of text, while
// X exposes message IDs. Both fixtures prepend a row only when scrolled.
const igPanel = source[4].document.querySelector('[role=group]')
const xPanel = source[5].document.querySelector('[role=log]')
function simulatePaging(panel, message) {
  let pages = 0
  panel.style.overflowY = 'auto'
  Object.defineProperties(panel, {
    clientHeight: { value: 500 },
    scrollHeight: { value: 2000 },
    scrollTop: {
      get: () => 0,
      set: (value) => {
        assert.ok(value < 0)
        panel.insertAdjacentHTML('afterbegin', message(++pages))
      },
    },
  })
  return () => pages
}
const igScrolls = simulatePaging(
  igPanel,
  (n) => `<div role="article"><span dir="auto">Earlier IG ${n}</span></div>`,
)
const xScrolls = simulatePaging(
  xPanel,
  (n) =>
    `<div data-testid="message-${n}"><div data-testid="message-text-${n}">Earlier X ${n}</div></div>`,
)
assert.equal((await history({ ...igPage, threadKey: '/direct/t/235' })).value, null)
assert.equal((await history({ ...xPage, chat: { ...xPage.chat, name: 'Other' } })).value, null)
assert.deepEqual([igScrolls(), xScrolls()], [0, 0])
for (const [request, element, site] of [
  [igPage, igPanel, 'IG'],
  [xPage, xPanel, 'X'],
]) {
  const result = await history(request)
  assert.equal(result.ok, true)
  assert.deepEqual(
    result.value.map((m) => m.text),
    ['Earlier ' + site + ' 1', site + ' body'],
  )
  assert.ok(result.value.every((m) => m.threadKey === request.threadKey))
  element.firstElementChild.remove()
}
assert.deepEqual([igScrolls(), xScrolls()], [1, 1])
// All three service editors are in-memory DOMs. Only a synthetic provider
// can receive the outgoing text in this compiled app test.
const sent = []
const mocks = [
  [
    3,
    panel,
    '<footer><div role="textbox" data-testid="conversation-compose-box-input" contenteditable="true"></div></footer>',
    '<div class="message-out" data-id="true_fixture@test_3"><div data-pre-plain-text="[10:47] You: "><span class="selectable-text" data-out></span></div></div>',
  ],
  [
    4,
    igPanel,
    '<footer><div><div role="textbox" aria-placeholder="Message" contenteditable="true"></div></div></footer>',
    '<div role="article"><span dir="auto" data-out></span></div>',
  ],
  [
    5,
    xPanel,
    '<footer><form data-testid="dm-composer-form"><textarea data-testid="dm-composer-textarea"></textarea></form></footer>',
    '<div data-testid="message-next"><div data-testid="message-text-next" data-out></div></div>',
  ],
]
for (const [tab, log, html, bubble] of mocks) {
  const win = source[tab]
  const doc = win.document
  doc.querySelector(tab === 3 ? '#main' : 'main').insertAdjacentHTML('beforeend', html)
  const bar = doc.querySelector('footer')
  const editor = bar.querySelector('[role=textbox],textarea')
  doc.execCommand = (action, _, value) => {
    assert.equal(action, 'insertText')
    editor.textContent = value
    editor.dispatchEvent(new win.Event('input', { bubbles: true }))
    return true
  }
  editor.addEventListener('input', () => {
    const value = tab === 5 ? editor.value : editor.textContent
    const btn = doc.createElement('button')
    btn.textContent = 'Send'
    btn.addEventListener('click', () => {
      sent.push([tab, value])
      if (tab === 5) editor.value = ''
      else editor.replaceChildren()
      btn.remove()
      log.insertAdjacentHTML('beforeend', bubble)
      const body = [...log.querySelectorAll('[data-out]')].at(-1)
      body.textContent = value
      body.getBoundingClientRect = () => new win.DOMRect(145, 10, 40, 20)
    })
    bar.append(btn)
  })
}
igPanel.querySelector('a img').src = 'https://scontent.cdninstagram.com/one.jpg'
igPanel
  .querySelector('a')
  .insertAdjacentHTML('beforeend', '<img src="https://scontent.cdninstagram.com/two.jpg">')
const sendRequest = (patch, from = inboxSender) =>
  new Promise((resolve) =>
    external(
      {
        action: 'send-text',
        site: 'whatsapp',
        chat: { name: 'Contact', tab: 3 },
        anchor: 'false_fixture@test_2',
        text: 'Hello',
        ...patch,
      },
      from,
      resolve,
    ),
  )
for (const patch of [
  { text: '' },
  { text: null },
  { text: 'x'.repeat(4001) },
  { text: '\0' },
  { anchor: undefined },
  { action: 'check-composer' },
  { action: 'check-composer', text: undefined, resume: true },
  { action: 'check-composer', text: undefined, candidate: 1 },
  { candidate: 'Match?' },
  { resume: 'true' },
  { ...igPage, threadKey: '/direct/inbox/', anchor: undefined },
  { ...xPage, threadKey: '/i/chat/other', anchor: undefined },
])
  assert.equal((await sendRequest(patch)).ok, false)
assert.equal((await sendRequest({}, sender())).ok, false)
assert.equal((await sendRequest({}, otherWindow)).value, 'wrong-chat')
assert.equal((await sendRequest({ anchor: 'another' })).value, 'wrong-chat')
assert.equal(
  (await sendRequest({ ...igPage, anchor: undefined, threadKey: '/direct/t/other' })).value,
  'wrong-chat',
)
assert.equal(
  (await sendRequest({ ...xPage, anchor: undefined, chat: { ...xPage.chat, name: 'Other' } }))
    .value,
  'wrong-chat',
)
assert.deepEqual(sent, [])
let loseReply = false

calls.length = 0
const requests = []
globalThis.chrome = {
  runtime: {
    sendMessage(id, data, respond) {
      assert.equal(id, connectorId)
      if (loseReply && data.action === 'send-text') return respond(undefined)
      if (['index-chats', 'older-thread'].includes(data.action))
        requests.push(structuredClone(data))
      external(data, sender(), (reply) => respond(structuredClone(reply)))
    },
  },
}
// Ensure the React scheduler uses the test process event loop instead of a long-lived port.
globalThis.MessageChannel = undefined
globalThis.clearTimeout = app.clearTimeout.bind(app)
async function wait(check, detail) {
  for (let i = 0; i < 80; i++) {
    if (check()) return
    await pause(15)
  }
  assert.fail(detail + ' ' + document.body.innerText)
}
try {
  await import('../dist/' + bundle)
  await wait(() => document.querySelectorAll('article').length === 3, 'render three sites')
  assert.deepEqual(calls, [0, 1, 2])
  assert.deepEqual(
    [...document.querySelectorAll('article .story > span:first-child')].map((e) => e.textContent),
    ['Caption', 'Post', 'Title'],
  )
  assert.equal(document.querySelectorAll('input[type=range]').length, 3)
  const frame = () => document.querySelector('iframe.post-viewer')
  const closePost = async () => {
    document.querySelector('dialog button[aria-label="Close"]').click()
    await wait(() => !document.querySelector('dialog') && !frame(), 'unmount player')
  }
  assert.equal(frame(), null)
  for (const [i, host] of [
    'www.instagram.com',
    'platform.twitter.com',
    'www.youtube-nocookie.com',
  ].entries()) {
    document.querySelectorAll('article .story')[i].click()
    await wait(frame, 'open feed post inside Ito')
    assert.equal(new URL(frame().src).hostname, host)
    assert.ok(document.querySelector('dialog a.original'))
    await closePost()
  }
  source[1].document.querySelector('[lang]').textContent = 'Updated'
  document.querySelector('button[aria-label="Check tabs now"]').click()
  await wait(() => document.body.innerText.includes('Updated'), 'refresh')
  document.querySelector('button[aria-label="Bookmark"]').click()
  await wait(() => app.localStorage.getItem('ito.prefs.v1')?.includes('Caption'), 'save bookmark')
  app.location.hash = '#messages'
  await wait(
    () => document.querySelector('.live-inbox aside')?.textContent.includes('Private'),
    'show chat',
  )
  assert.deepEqual(calls.slice(-3), [3, 4, 5])
  const rows = () => [...document.querySelectorAll('.live-inbox .contact')]

  assert.equal(rows().length, 3)
  for (const [idx, body] of ['WA body', 'IG body', 'X body'].entries()) {
    rows()
      .find((e) => e.querySelector('.brand').title === ['WhatsApp', 'Instagram', 'X'][idx])
      .click()
    await wait(
      () => document.querySelector('.bubble p')?.textContent.startsWith(body),
      'select ' + body,
    )
    assert.equal(document.querySelectorAll('.bubble').length, 1)
    assert.equal(app.localStorage.getItem('ito.prefs.v1').includes(body), false)
  }
  document.querySelector('.thread header button[aria-haspopup]').click()
  await wait(() => document.querySelector('.choices button'), 'display linked profile candidates')
  document.querySelector('.choices button:has(.brand[title=WhatsApp])').click()
  await wait(
    () => JSON.parse(app.localStorage.getItem('ito.prefs.v1')).groups[0]?.length === 2,
    'link contacts',
  )
  await wait(
    () => rows().length === 2 && document.querySelectorAll('.bubble:not(.preview)').length === 2,
    'merge conversations',
  )
  assert.deepEqual(
    [...document.querySelectorAll('.bubble > small .brand')].map((el) => el.title),
    ['WhatsApp', 'X'],
  )
  document.querySelector('.thread header button[aria-haspopup]').click()
  const igChat = () =>
    [...document.querySelectorAll('.choices button')].find(
      (button) =>
        button.querySelector('.brand')?.title === 'Instagram' &&
        button.querySelector('small')?.textContent === 'Chat',
    )
  await wait(igChat, 'display Instagram chat')
  igChat().click()
  await wait(
    () => rows().length === 1 && document.querySelectorAll('.bubble:not(.preview)').length === 3,
    'merge all three inboxes',
  )
  assert.deepEqual(
    [...document.querySelectorAll('.bubble > small .brand')].map((el) => el.title).sort(),
    ['Instagram', 'WhatsApp', 'X'],
  )
  assert.equal(document.querySelectorAll('.destinations option').length, 3)
  assert.equal(rows()[0].querySelectorAll('.brand').length, 1)
  assert.equal(document.querySelectorAll('.thread header .brand').length, 0)
  assert.equal(frame(), null)
  const gallery = document.querySelector('.bubble .album')
  assert.equal(gallery.querySelectorAll('img').length, 2)
  gallery.querySelector('button').click()
  await wait(
    () => document.querySelector('dialog.photo-viewer[open] img')?.src.endsWith('/one.jpg'),
    'enlarge an image',
  )
  document.querySelector('button[aria-label="Next photo"]').click()
  await wait(
    () => document.querySelector('dialog.photo-viewer img')?.src.endsWith('/two.jpg'),
    'page within an album',
  )
  document.querySelector('button[aria-label="Close photo"]').click()
  await wait(() => !document.querySelector('dialog'), 'close album')
  document.querySelector('.bubble .shared-post').click()
  await wait(frame, 'open a shared card from the merged chat')
  assert.equal(frame().src, 'https://www.instagram.com/reel/AbC/embed/captioned/')
  await closePost()
  assert.equal(document.querySelectorAll('.bubble').length, 3)
  assert.equal(app.localStorage.getItem('ito.prefs.v1').includes('/reel/AbC/'), false)
  const route = document.querySelector('select[aria-label="Reply via"]')
  route.value = [...route.options].find((o) => o.textContent === 'WhatsApp Web').value
  route.dispatchEvent(new app.Event('change', { bubbles: true }))
  await wait(
    () => document.querySelector('.destinations .brand')?.title === 'WhatsApp',
    'choose reply account',
  )
  assert.equal(document.querySelectorAll('.bubble').length, 3)
  document.querySelector('.thread header button[aria-haspopup]').click()
  const button = (name) =>
    [...document.querySelectorAll('.account-picker button')].find((b) => b.textContent === name)
  const submit = () => document.querySelector('.account-picker button[type=submit]').click()
  const profile = () => JSON.parse(app.localStorage.getItem('ito.prefs.v1')).groups[0]
  const openEditor = async () => {
    document.querySelector('.thread header button[aria-haspopup]').click()
    await wait(() => button('Edit profile'), 'show settings')
  }
  await wait(() => button('Edit profile'), 'open existing links')
  button('Edit profile').click()
  await wait(() => document.querySelector('input[name=alias]'), 'edit local name')
  document.querySelector('input[name=alias]').value = 'Local name'
  document.querySelector('select[name=replyVia]').value = 'instagram'
  submit()
  await wait(
    () =>
      document.querySelector('.thread h2')?.textContent === 'Local name' &&
      document.querySelector('.destinations .brand')?.title === 'Instagram',
    'preserve linked chats and change reply preference',
  )
  assert.equal(profile()[0].name, 'Contact')
  await openEditor()
  button('Add account').click()
  const field = () => document.querySelector('.account-picker form input')
  const fill = (value) => {
    Object.getOwnPropertyDescriptor(app.HTMLInputElement.prototype, 'value').set.call(
      field(),
      value,
    )
    field().dispatchEvent(new app.Event('input', { bubbles: true }))
  }
  await wait(field, 'add a profile')
  fill('https://www.instagram.com/first/')
  submit()
  await wait(() => profile()?.length === 4, 'save an extra link')
  await openEditor()
  document.querySelector('button[aria-label="Edit Instagram profile"]').click()
  await wait(() => field()?.value === '@first', 'pre-fill only the profile to replace')
  fill('@new.name')
  submit()
  await wait(() => profile()[3]?.name === '@new.name', 'update the existing link')
  assert.equal(document.querySelectorAll('.bubble').length, 3)
  await openEditor()
  document.querySelector('button[aria-label="Unlink @new.name"]').click()
  await wait(() => profile()?.length === 3, 'remove just the profile')
  await openEditor()
  const unlinkIG = () => document.querySelector('.account-picker button[aria-label="Unlink IG"]')
  await wait(unlinkIG, 'remove Instagram from linked chats')
  unlinkIG().click()
  await wait(
    () => rows().length === 2 && document.querySelectorAll('.bubble').length === 2,
    'keep the other two conversations merged',
  )
  document.querySelector('.thread header button[aria-haspopup]').click()
  await wait(
    () => document.querySelector('.account-picker button[aria-label^=Unlink]'),
    'show unlink action',
  )
  document.querySelector('.account-picker button[aria-label^=Unlink]').click()
  await wait(
    () => !JSON.parse(app.localStorage.getItem('ito.prefs.v1')).groups.length,
    'unlink accounts',
  )
  await wait(
    () => rows().length === 3 && document.querySelectorAll('.bubble').length === 1,
    'split conversations',
  )
  // Re-link only the two direct inboxes and exercise the actual React
  // controls. Catch duplicate overlap and accidentally paging both sources.
  const discover = document.querySelector('.live-inbox .more-chats')
  discover.click()
  await wait(
    () =>
      requests.length === 2 &&
      document.body.textContent.includes('Instagram 1 · X 1') &&
      !discover.disabled,
    'scan both direct inboxes',
  )
  assert.deepEqual(requests.splice(0), [
    { action: 'index-chats', site: 'instagram', tab: 4 },
    { action: 'index-chats', site: 'x', tab: 5 },
  ])
  rows()
    .find((e) => e.querySelector('.brand').title === 'X')
    .click()
  await wait(() => document.querySelector('.bubble p')?.textContent === 'X body', 'choose X chat')
  document.querySelector('.thread header button[aria-haspopup]').click()
  await wait(igChat, 're-link Instagram')
  igChat().click()
  const texts = () => [...document.querySelectorAll('.bubble p')].map((el) => el.textContent).sort()
  const historyButton = (name) =>
    document.querySelector(
      '.history-actions button[title="Load earlier messages from ' + name + '"]',
    )
  await wait(
    () => rows().length === 2 && document.querySelectorAll('.history-source').length === 2,
    'render history controls',
  )
  const all = 'all linked chats'
  for (const [name, expectedSite] of [
    ['Instagram', 'instagram'],
    ['Twitter (X)', 'x'],
  ]) {
    const before = texts().length
    historyButton(name).click()
    await wait(() => texts().length === before + 1 && !historyButton(name).disabled, 'page ' + name)
    assert.equal(requests.length, 1)
    const request = requests.pop()
    assert.equal(request.site, expectedSite)
    assert.equal(request.loaded, 1)
    assert.equal(
      request.threadKey,
      expectedSite === 'instagram' ? igPage.threadKey : xPage.threadKey,
    )
    assert.deepEqual([igScrolls(), xScrolls()], [2, expectedSite === 'instagram' ? 1 : 2])
  }
  assert.deepEqual(texts(), ['Earlier IG 2', 'Earlier X 2', 'IG body Instagram reel', 'X body'])
  historyButton(all).click()
  await wait(() => texts().length === 6 && !historyButton(all).disabled, 'page both linked chats')
  assert.deepEqual(requests.map((r) => r.site).sort(), ['instagram', 'x'])
  assert.ok(requests.every((r) => r.loaded === 2))
  assert.deepEqual(texts(), [
    'Earlier IG 2',
    'Earlier IG 3',
    'Earlier X 2',
    'Earlier X 3',
    'IG body Instagram reel',
    'X body',
  ])
  assert.equal(document.querySelector('article'), null)
  assert.equal(app.localStorage.getItem('ito.prefs.v1').includes('Private'), false)
  // Re-link WhatsApp to the merged thread and submit through each provider.
  document.querySelector('.thread header button[aria-haspopup]').click()
  const whatsappChoice = () => document.querySelector('.choices button:has(.brand[title=WhatsApp])')
  await wait(whatsappChoice, 'show WhatsApp choice')
  whatsappChoice().click()
  await wait(
    () => document.querySelectorAll('.destinations option').length === 3,
    'choose from three reply routes',
  )
  const sendButton = () => document.querySelector('.compose button[aria-label^="Send via"]')
  const draft = () => document.querySelector('.compose textarea')
  const type = (value) => {
    Object.getOwnPropertyDescriptor(app.HTMLTextAreaElement.prototype, 'value').set.call(
      draft(),
      value,
    )
    draft().dispatchEvent(new app.Event('input', { bubbles: true }))
  }
  async function selectRoute(label) {
    const menu = document.querySelector('select[aria-label="Reply via"]')
    menu.value = [...menu.options].find((o) => o.textContent === label).value
    menu.dispatchEvent(new app.Event('change', { bubbles: true }))
    await wait(
      () => sendButton()?.title === 'Send via ' + label + ' · ⌘ Enter',
      'verified composer ' + label,
    )
  }
  function pressSend() {
    const event = new app.MouseEvent('click', { bubbles: true })
    // Simulate trusted input solely in the isolated browser fixture.
    Object.defineProperty(event, 'isTrusted', { value: true })
    sendButton().dispatchEvent(event)
  }
  assert.deepEqual(sent, [])
  await selectRoute('Instagram')
  type('A separate draft')
  await selectRoute('WhatsApp Web')
  assert.equal(draft().value, '')
  for (const [idx, label] of ['WhatsApp Web', 'Instagram', 'Twitter (X)'].entries()) {
    await selectRoute(label)
    if (idx === 1) assert.equal(draft().value, 'A separate draft')
    const text = 'Send through ' + label
    type(text)
    await wait(() => !sendButton().disabled, 'allow a verified send')
    sendButton().click()
    assert.equal(sent.length, idx)
    pressSend()
    pressSend()
    await wait(
      () => draft().value === '' && texts().includes(text),
      'reflect single submission in merged timeline ' + label,
    )
    assert.equal(sent.length, idx + 1)
    assert.deepEqual(sent[idx], [idx + 3, text])
  }
  // Simulate a previous Instagram insertion that left a draft behind
  // without the trailing newline in Ito. Reopening must not insert twice.
  const igEditor = source[4].document.querySelector('footer [role=textbox]')
  igEditor.innerHTML = '<p><span>Existing draft</span></p>'
  igEditor.dispatchEvent(new source[4].Event('input', { bubbles: true }))
  const menu = document.querySelector('select[aria-label="Reply via"]')
  menu.value = [...menu.options].find((o) => o.textContent === 'Instagram').value
  menu.dispatchEvent(new app.Event('change', { bubbles: true }))
  await wait(
    () => document.querySelector('.send-status')?.textContent.includes('Finish the draft'),
    'detect source draft',
  )
  type('Existing draft\n')
  await wait(
    () =>
      !sendButton().disabled &&
      document.querySelector('.send-status')?.textContent.includes('Matches your Instagram draft'),
    'offer matched draft',
  )
  assert.equal(sent.length, 3)
  type('Changed')
  await wait(() => sendButton().disabled, 'disable for a different draft')
  assert.equal(igEditor.textContent, 'Existing draft')
  type('Existing draft\n')
  await wait(() => !sendButton().disabled, 'ready to send original draft')
  pressSend()
  await wait(() => draft().value === '' && sent.length === 4, 'send matching draft once')
  assert.deepEqual(sent[3], [4, 'Existing draft'])
  await selectRoute('Twitter (X)')
  loseReply = true
  type('Keep on timeout')
  await wait(() => !sendButton().disabled, 'allow next draft')
  pressSend()
  await wait(
    () => document.querySelector('.send-status')?.textContent.includes('unconfirmed'),
    'surface uncertain send',
  )
  assert.equal(draft().value, 'Keep on timeout')
  assert.equal(sendButton().disabled, true)
  assert.equal(sent.length, 4)
  assert.equal(app.localStorage.getItem('ito.prefs.v1').includes('Keep on timeout'), false)
  app.location.hash = '#saved'
  await wait(
    () => document.querySelector('article')?.textContent.includes('Caption'),
    'load saved post',
  )
  assert.equal(document.body.innerText.includes('Private'), false)
  console.log(
    'Compiled connector and localhost UI passed feed, bookmark, merged inbox, discovery, paging, photo viewer and sending checks.',
  )
} finally {
  Object.defineProperty(document, 'hidden', { value: true })
  document.dispatchEvent(new app.Event('visibilitychange'))
  for (const session of sessions) await session.close()
}
