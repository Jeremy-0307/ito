// Exercise the shipped localhost bundle in memory without any personal browser data.
import 'fake-indexeddb/auto'
import { createStore, set, get } from 'idb-keyval'
import { readFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { toLibrary } from '../src/live.ts'
import { listHistory, loadHistory } from '../src/localHistory.ts'

const bundle = readFileSync('dist/index.html', 'utf8').match(/src="([^"]+\.js)"/)[1]
const app = new Window({
  url: 'http://127.0.0.1:4197/#feed',
  settings: { enableJavaScriptEvaluation: false, enableImageFileLoading: false },
})
app.document.body.innerHTML = '<div id="root"></div>'
for (const name of [
  'document',
  'window',
  'navigator',
  'location',
  'localStorage',
  'MutationObserver',
  'HTMLElement',
  'Node',
  'HTMLIFrameElement',
  'Element',
  'Event',
  'CustomEvent',
]) {
  Object.defineProperty(globalThis, name, { configurable: true, value: app[name] })
}
globalThis.MessageChannel = undefined
const storage = createStore('ito-local-v1', 'library')
const saved = toLibrary([
  { source: 'youtube', title: 'Saved video', url: 'https://www.youtube.com/watch?v=abcdefghijk' },
])
await set('content', saved, storage)
const calls = []
let connected = false
let caption = 'First photo'
const local = { site: 'whatsapp', name: 'Local', preview: 'Private', time: '10:00', unread: true }
const indexed = { ...local, name: 'Offscreen', preview: 'Scanned', time: '09:30' }
const [older, anchor, newest] = ['Earlier text', 'Shared anchor', 'New reply'].map((text, i) => ({
  id: 'testmessage'.padEnd(21, '0') + i,
  text,
  outgoing: i === 1,
  time: '09:3' + i,
}))
let whatsapp = true
let active = false
globalThis.chrome = {
  runtime: {
    sendMessage(id, data, respond) {
      calls.push(data)
      if (data.action === 'index-whatsapp') {
        respond({ ok: true, value: [{ ...local, preview: 'Stale' }, indexed] })
        return
      }
      if (data.action === 'older-thread') {
        respond({ ok: true, value: [older, anchor] })
        return
      }
      if (data.action === 'refresh-thread') {
        respond({
          ok: true,
          value: active && data.chat.name === indexed.name ? [anchor, newest] : null,
        })
        return
      }
      if (data.action === 'thread') {
        active = data.chat.name === indexed.name
        respond({
          ok: true,
          value: active
            ? [anchor]
            : [{ text: 'Thread loaded https://youtu.be/abcdefghijk?si=example', outgoing: true }],
        })
        return
      }
      if (data.action === 'open') {
        connected = true
        respond({ ok: true, value: true })
        return
      }
      const inbox = data.inbox
      respond({
        ok: true,
        value: {
          version: 4,
          build: '0.5.0',
          library: toLibrary(
            !connected || inbox
              ? []
              : [
                  { source: 'instagram', title: caption, url: 'https://www.instagram.com/p/abc/' },
                  { source: 'x', title: 'Latest', url: 'https://x.com/user/status/123' },
                ],
          ),
          chats: inbox && whatsapp ? [local] : [],
          sources: inbox
            ? {
                whatsapp: whatsapp
                  ? { status: 'ready', count: 1, tab: 7 }
                  : { status: 'closed', count: 0 },
              }
            : { instagram: { status: connected ? 'ready' : 'closed', count: Number(connected) } },
          checked: Date.now(),
        },
      })
    },
  },
}
async function wait(check, reason) {
  for (let i = 0; i < 100; i++) {
    if (check()) return
    await pause(15)
  }
  assert.fail(reason + ' ' + document.body.textContent)
}
const q = (selector) => document.querySelector(selector)
const text = () => document.body.textContent
function hideInbox(hidden) {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
  document.dispatchEvent(new app.Event('visibilitychange'))
}
const contacts = () => [...document.querySelectorAll('.live-inbox .contact')]
const bubbles = () => [...document.querySelectorAll('.conversation .bubble')]
try {
  await import('../dist/' + bundle)
  await wait(
    () => text().includes('Saved video') && text().includes('Connect accounts'),
    'load saved links',
  )
  q('.connection-status button').click()
  await wait(() => text().includes('Open tab'), 'accounts sheet')
  q('button[aria-label="Open Instagram"]').click()
  await wait(() => document.querySelectorAll('article').length === 3, 'mix sources')
  assert.deepEqual(calls.find((c) => c.action === 'open').site, 'instagram')
  assert.equal(document.querySelectorAll('input[type=range]').length, 3)
  caption = 'Updated photo'
  q('button[aria-label="Check tabs now"]').click()
  await wait(() => text().includes(caption), 'refresh post')
  app.location.hash = '#messages'
  await wait(() => q('.live-inbox .contact')?.textContent.includes('Private'), 'inbox')
  q('.live-inbox .contact').click()
  await wait(() => calls.at(-1).chat?.name === 'Local', 'open the selected chat')
  await wait(() => q('.bubble.sent')?.textContent.includes('Thread loaded'), 'selected thread')
  assert.equal(q('iframe'), null)
  q('.bubble .shared-post').click()
  await wait(
    () => q('iframe')?.src === 'https://www.youtube-nocookie.com/embed/abcdefghijk',
    'shared video',
  )
  q('dialog button[aria-label="Close"]').click()
  await wait(() => !q('iframe') && q('.bubble.sent'), 'return to chat')
  assert.equal(q('article'), null)
  hideInbox(true)
  await wait(() => !text().includes('Private'), 'hide previews')
  hideInbox(false)
  await wait(() => text().includes('Private'), 'restore previews')
  await wait(
    () => q('.thread h2')?.textContent === 'Local' && q('.thread-issue'),
    'restore selected contact after tab changes',
  )
  assert.equal(calls.filter((c) => c.action === 'thread').length, 1)
  q('.thread-issue button').click()
  await wait(
    () => q('.bubble.sent')?.textContent.includes('Thread loaded'),
    'recover from a stale source using retry',
  )
  assert.equal(calls.filter((c) => c.action === 'thread').length, 2)

  q('.live-inbox .more-chats').click()
  await wait(() => contacts().length === 2, 'expand the WhatsApp list')
  assert.deepEqual(
    calls.find((c) => c.action === 'index-whatsapp'),
    { action: 'index-whatsapp', tab: 7 },
  )
  assert.equal(calls.filter((c) => c.action === 'thread').length, 2)
  assert.ok(contacts().some((row) => row.textContent.includes('Private')))
  contacts()
    .find((row) => row.textContent.includes('Offscreen'))
    .click()
  await wait(() => q('.bubble.sent')?.textContent.includes(anchor.text), 'open an indexed chat')
  const target = calls.filter((c) => c.action === 'thread').at(-1)
  assert.equal(target.indexed, true)
  assert.equal(target.chat.name, indexed.name)
  assert.equal(target.chat.tab, 7)
  q('.history-control button').click()
  await wait(() => bubbles().length === 2, 'load older WhatsApp messages without duplicates')
  const page = calls.find((c) => c.action === 'older-thread')
  assert.equal(page.before, anchor.id)
  assert.deepEqual(page.chat, { name: indexed.name, tab: 7 })
  assert.ok(bubbles()[0].textContent.includes(older.text))

  // A source tab may recycle the old messages while Ito is hidden.
  hideInbox(true)
  await wait(
    () => !text().includes(indexed.name) && !bubbles().length,
    'hide saved and indexed rows',
  )
  hideInbox(false)
  await wait(() => bubbles().length === 3, 'keep earlier text while refreshing the live window')
  assert.ok(bubbles()[2].textContent.includes(newest.text))
  assert.equal(calls.filter((c) => c.action === 'thread').length, 3)

  whatsapp = false
  app.location.hash = '#feed'
  await wait(() => !q('.live-inbox'), 'leave inbox')
  app.location.hash = '#messages'
  await wait(
    () => contacts().length === 1 && contacts()[0].textContent.includes('Saved'),
    'reopen saved chat while disconnected',
  )
  contacts()[0].click()
  await wait(() => bubbles().length === 3, 'restore the complete saved timeline')
  for (const [i, line] of [older, anchor, newest].entries()) {
    assert.ok(bubbles()[i].textContent.includes(line.text))
  }
  assert.equal(q('.compose'), null)
  assert.equal(q('.history-control'), null)
  assert.equal(calls.filter((c) => c.action === 'thread').length, 3)
  const [savedChat] = await listHistory()
  assert.equal(savedChat.name, indexed.name)
  assert.equal((await loadHistory(savedChat)).length, 3)
  q('button[aria-label="Inbox accounts"]').click()
  await wait(() => q('.history-settings')?.textContent.includes('1 saved'), 'history settings')
  q('.history-settings button').click()
  await wait(() => q('.history-settings button.danger'), 'confirm clearing local history')
  q('.history-settings button.danger').click()
  await wait(
    () =>
      !contacts().length &&
      !bubbles().length &&
      q('.history-settings')?.textContent.includes('0 saved'),
    'clear saved chats',
  )
  assert.deepEqual(await listHistory(), [])
  assert.deepEqual(await loadHistory(savedChat), [])
  assert.equal(localStorage.getItem('ito.prefs.v1').includes(anchor.text), false)
  connected = false
  app.location.hash = '#feed'
  await wait(() => text().includes('Saved video') && !text().includes('Private'), 'restore library')
  assert.deepEqual(await get('content', storage), saved)
  assert.equal(localStorage.getItem('ito.prefs.v1').includes('Private'), false)
  console.log(
    'Compiled localhost app passed library, connection, inbox, paging, offline history and clearing checks.',
  )
} finally {
  Object.defineProperty(document, 'hidden', { value: true })
  document.dispatchEvent(new app.Event('visibilitychange'))
  await app.close()
}
