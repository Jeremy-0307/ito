// Exercise the shipped localhost bundle in memory without any personal browser data.
import 'fake-indexeddb/auto'
import { createStore, set, get } from 'idb-keyval'
import { readFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { toLibrary } from '../src/live.ts'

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
globalThis.chrome = {
  runtime: {
    sendMessage(id, data, respond) {
      calls.push(data)
      if (data.action === 'refresh-thread') {
        respond({ ok: true, value: null })
        return
      }
      if (data.action === 'thread') {
        respond({
          ok: true,
          value: [
            { text: 'Thread loaded https://youtu.be/abcdefghijk?si=example', outgoing: true },
          ],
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
          library: toLibrary(
            !connected || inbox
              ? []
              : [
                  { source: 'instagram', title: caption, url: 'https://www.instagram.com/p/abc/' },
                  { source: 'x', title: 'Latest', url: 'https://x.com/user/status/123' },
                ],
          ),
          chats: inbox ? [{ name: 'Local', preview: 'Private', time: '10:00', unread: true }] : [],
          sources: inbox
            ? { whatsapp: { status: 'ready', count: 1, tab: 7 } }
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
  Object.defineProperty(document, 'hidden', { configurable: true, value: true })
  document.dispatchEvent(new app.Event('visibilitychange'))
  await wait(() => !text().includes('Private'), 'hide previews')
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  document.dispatchEvent(new app.Event('visibilitychange'))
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
  connected = false
  app.location.hash = '#feed'
  await wait(() => text().includes('Saved video') && !text().includes('Private'), 'restore library')
  assert.deepEqual(await get('content', storage), saved)
  assert.equal(localStorage.getItem('ito.prefs.v1').includes('Private'), false)
  console.log(
    'Compiled localhost app passed saved-library, connect, refresh, inbox and disconnect checks.',
  )
} finally {
  Object.defineProperty(document, 'hidden', { value: true })
  document.dispatchEvent(new app.Event('visibilitychange'))
  await app.close()
}
