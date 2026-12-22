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
// Only an active inbox may page an already-selected WhatsApp thread.
assert.equal(manifest.version, '0.5.0')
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
globalThis.chrome = {
  runtime: {
    sendMessage(id, data, respond) {
      assert.equal(id, connectorId)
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
  assert.equal(document.querySelector('article'), null)
  assert.equal(app.localStorage.getItem('ito.prefs.v1').includes('Private'), false)
  app.location.hash = '#saved'
  await wait(
    () => document.querySelector('article')?.textContent.includes('Caption'),
    'load saved post',
  )
  assert.equal(document.body.innerText.includes('Private'), false)
  console.log(
    'Compiled connector and localhost UI passed isolated feed, update, bookmark and inbox checks.',
  )
} finally {
  Object.defineProperty(document, 'hidden', { value: true })
  document.dispatchEvent(new app.Event('visibilitychange'))
  for (const session of sessions) await session.close()
}
