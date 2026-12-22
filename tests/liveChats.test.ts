import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { readLiveChats, showChat } from '../src/liveChats.ts'

function setup(t: TestContext, url = 'https://web.whatsapp.com/') {
  const window = new Window({ url, width: 480, height: 320 })
  const { document, location, HTMLElement } = window
  const injected = { window, document, location, HTMLElement }
  Object.assign(globalThis, injected)
  t.after(() => {
    for (const key of Object.keys(injected)) Reflect.deleteProperty(globalThis, key)
    window.close()
  })

  // happy-dom has no layout engine. Give the pane and its descendants
  // independent bounds so rows can be rendered but scrolled out of view.
  t.mock.method(HTMLElement.prototype, 'getBoundingClientRect', function (this: Element) {
    const y = Number(this.closest('[data-top]')?.getAttribute('data-top') ?? 0)
    return new window.DOMRect(0, y, 200, this.id === 'pane-side' ? 180 : 20)
  })
  t.mock.method(HTMLElement.prototype, 'checkVisibility', function (this: Element) {
    return !this.closest('[data-invisible]')
  })
  document.body.innerHTML = '<div id="pane-side"></div><div id="main"></div>'
  return { pane: document.getElementById('pane-side')!, main: document.getElementById('main')! }
}

function row(name: string, badge = '') {
  return `<div role="row">
    <div role="gridcell" tabindex="0">
      <div tabindex="-1">
        <div role="gridcell">
          <span dir="auto" title="${name}">${name}</span>
          <div>08:30</div>
        </div>
        <span title="Preview">Preview</span>
        <span title="Extra">Extra</span>
        <span aria-label="${badge}"></span>
      </div>
    </div>
  </div>`
}

test('reads only sidebar previews, including English and Spanish unread labels', (t) => {
  const { pane, main } = setup(t)
  pane.innerHTML =
    row('A', '1 unread message') +
    row('B', '2 mensajes no leídos') +
    row('C', '1 mensaje sin leer') +
    row('D', 'Mark as unread')
  main.innerHTML = row('Other', '1 unread message')
  assert.deepEqual(
    readLiveChats(),
    ['A', 'B', 'C', 'D'].map((name) => ({
      name,
      preview: 'Preview',
      time: '08:30',
      unread: name !== 'D',
    })),
  )
  assert.equal(showChat('Other'), false)
})

test('ignores hidden and scrolled rows and never substitutes other fields for a hidden preview', (t) => {
  const { pane } = setup(t)
  pane.innerHTML = `<div data-top="200">${row('A')}</div>
    <div data-invisible>${row('B')}</div>
    <div aria-hidden="true">${row('C')}</div>
    ${row('D')}`
  pane.querySelectorAll('span[title="Preview"]')[3].setAttribute('hidden', '')
  assert.deepEqual(readLiveChats(), [{ name: 'D', preview: '', time: '08:30', unread: false }])
  for (const name of ['A', 'B', 'C']) assert.equal(showChat(name), false)
})

test('limits previews to the first line and 240 code units, preserving whole emoji', (t) => {
  const { pane } = setup(t)
  pane.innerHTML = row('A')
  const preview = pane.querySelector('span[title="Preview"]')!
  for (const separator of ['\r\n', '\n', '\r', '\u2028', '\u2029']) {
    preview.setAttribute('title', 'First' + separator + 'Second')
    assert.equal(readLiveChats()[0].preview, 'First')
  }
  preview.setAttribute('title', 'A'.repeat(240) + 'More')
  assert.equal(readLiveChats()[0].preview, 'A'.repeat(240))
  preview.setAttribute('title', 'B'.repeat(239) + '🙂')
  assert.equal(readLiveChats()[0].preview, 'B'.repeat(239))
})

test('clicks the exact unique visible row only, rechecking duplicates and stale names', (t) => {
  const { pane } = setup(t)
  pane.innerHTML = row('A') + row('AB')
  const clicked = t.mock.fn()
  pane.querySelector('[tabindex="-1"]')!.addEventListener('click', clicked)
  readLiveChats()
  assert.equal(clicked.mock.callCount(), 0)
  assert.equal(showChat('a'), false)
  assert.equal(showChat('A'), true)
  pane.insertAdjacentHTML('beforeend', row('A'))
  assert.equal(showChat('A'), false)
  assert.equal(clicked.mock.callCount(), 1)
  pane.innerHTML = row('AB')
  assert.equal(showChat('A'), false)
})

test('neither reads nor clicks outside the WhatsApp Web origin', (t) => {
  const { pane } = setup(t, 'https://web.whatsapp.com.example.org/')
  pane.innerHTML = row('A')
  assert.deepEqual(readLiveChats(), [])
  assert.equal(showChat('A'), false)
})

test('the selected WhatsApp row can have tabindex zero and a nested clickable cell', (t) => {
  const { pane } = setup(t)
  pane.innerHTML = row('A').replace('tabindex="-1"', 'tabindex="0" aria-selected="true"')
  const clicked = t.mock.fn()
  pane.querySelector('span[dir=auto]')!.addEventListener('click', clicked)
  assert.equal(showChat('A'), true)
  assert.equal(clicked.mock.callCount(), 0)
  pane.querySelector('[aria-selected]')!.setAttribute('aria-selected', 'false')
  assert.equal(showChat('A'), true)
  assert.equal(clicked.mock.callCount(), 1)
})
