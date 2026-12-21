// Exercise the actual compiled React application and the functions Chrome will
// serialize, without opening any accounts or requesting any media.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import { Script } from 'node:vm'
import { Window } from 'happy-dom'

const bundle = readFileSync('dist-live/index.html', 'utf8').match(/src="([^"]+\.js)"/)[1]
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
const app = page('chrome-extension://local/index.html', '<div id="root"></div>')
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
wa.HTMLElement.prototype.getBoundingClientRect = () => new wa.DOMRect(0, 0, 100, 10)
wa.HTMLElement.prototype.checkVisibility = () => true
const calls = []
const tabs = source.map((win, id) => ({ url: win.location.href, id }))
const api = {
  tabs: { query: async ({ url }) => tabs.filter((t) => t.url.startsWith(url.slice(0, -1))) },
  scripting: {
    executeScript: async ({ target: { tabId }, func }) => {
      calls.push(tabId)
      const window = source[tabId]
      const { document, location, HTMLElement } = window
      const result = new Script('(' + func.toString() + ')()').runInNewContext({
        window,
        document,
        location,
        HTMLElement,
        URL,
        URLSearchParams,
      })
      return [{ result: structuredClone(result) }]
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
  'Node',
  'HTMLIFrameElement',
  'Element',
  'Event',
  'CustomEvent',
]) {
  Object.defineProperty(globalThis, name, { configurable: true, value: app[name] })
}
globalThis.chrome = api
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
  await import('../dist-live/' + bundle)
  await wait(() => document.querySelectorAll('article').length === 3, 'render three sites')
  assert.deepEqual(calls, [0, 1, 2])
  assert.deepEqual(
    [...document.querySelectorAll('article .story > span:first-child')].map((e) => e.textContent),
    ['Caption', 'Post', 'Title'],
  )
  assert.equal(document.querySelectorAll('input[type=range]').length, 3)
  source[1].document.querySelector('[lang]').textContent = 'Updated'
  document.querySelector('button[aria-label="Check tabs now"]').click()
  await wait(() => document.body.innerText.includes('Updated'), 'refresh')
  document.querySelector('button[aria-label="Bookmark"]').click()
  await wait(() => app.localStorage.getItem('ito.prefs.v1')?.includes('Caption'), 'save bookmark')
  app.location.hash = '#messages'
  app.dispatchEvent(new app.HashChangeEvent('hashchange'))
  await wait(
    () => document.querySelector('.live-inbox .contact')?.textContent.includes('Private'),
    'show chat',
  )
  assert.equal(calls.at(-1), 3)
  assert.equal(document.querySelector('article'), null)
  assert.equal(app.localStorage.getItem('ito.prefs.v1').includes('Private'), false)
  app.location.hash = '#saved'
  app.dispatchEvent(new app.HashChangeEvent('hashchange'))
  await wait(
    () => document.querySelector('article')?.textContent.includes('Caption'),
    'load saved post',
  )
  assert.equal(document.body.innerText.includes('Private'), false)
  console.log('Compiled extension passed isolated feed, update, bookmark and inbox checks.')
} finally {
  Object.defineProperty(document, 'hidden', { value: true })
  document.dispatchEvent(new app.Event('visibilitychange'))
  for (const session of sessions) await session.close()
}
