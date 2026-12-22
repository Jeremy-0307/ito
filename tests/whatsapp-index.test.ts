import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Script } from 'node:vm'
import { Window } from 'happy-dom'
import { scanChatList } from '../src/liveChats.ts'
import type { Preview } from '../src/direct.ts'

// Use real DOM mutations to emulate WhatsApp recycling the rendered list.
// Serialize the injected function to ensure it has no module-scope dependencies.
function setup(t: TestContext, names: string[], start = 40, url = 'https://web.whatsapp.com/') {
  const window = new Window({
    url,
    width: 480,
    height: 320,
    settings: { enableImageFileLoading: false },
  })
  const { document, location, HTMLElement } = window
  t.after(() => window.close())
  document.body.innerHTML = '<div id="pane-side"></div><div id="main"></div>'
  const pane = document.getElementById('pane-side')!
  const height = 160
  let top = start
  const offsets: number[] = []
  const clicked = t.mock.fn()
  pane.addEventListener('click', clicked)
  pane.addEventListener('pointerdown', clicked)
  t.mock.method(HTMLElement.prototype, 'checkVisibility', () => true)
  t.mock.method(HTMLElement.prototype, 'getBoundingClientRect', function (this: Element) {
    const row = this.closest('[role=row]')
    return new window.DOMRect(
      0,
      row ? Number(row.getAttribute('data-top')) - top : 0,
      200,
      row ? 20 : height,
    )
  })
  const onMove = { run: (_offset: number) => {} }
  function paint() {
    const first = Math.max(0, Math.floor(top / 20) - 1)
    pane.innerHTML = names
      .slice(first, first + 12)
      .map(
        (name, i) => `
      <div role="row" data-top="${(first + i) * 20}">
        <div role="gridcell">
          <span dir="auto" title="${name}">${name}</span><span>08:30</span>
        </div>
        <span title="Preview&#10;Second"></span>
        <span aria-label="2 mensajes sin leer"></span>
        <img src="https://pps.whatsapp.invalid/example.jpg">
      </div>`,
      )
      .join('')
  }
  Object.defineProperties(pane, {
    clientHeight: { value: height },
    scrollHeight: { get: () => names.length * 20 },
    scrollTop: {
      get: () => top,
      set: (v: number) => {
        top = v
        offsets.push(v)
        paint()
        onMove.run(v)
      },
    },
  })
  paint()
  const execute = async (wanted?: string): Promise<Preview[]> => {
    const result = await new Script('(' + scanChatList.toString() + ')(wanted)').runInNewContext({
      window,
      document,
      location,
      HTMLElement,
      wanted,
    })
    return structuredClone(result)
  }
  return { window, pane, execute, clicked, offsets, onMove }
}
const names = (size: number) => Array.from({ length: size }, (_, i) => 'Contact ' + i)

test('explicit WhatsApp scan indexes recycled chat rows, skips duplicate titles and restores position', async (t) => {
  const list = names(30)
  list[23] = list[2]
  const { pane, execute, clicked, offsets } = setup(t, list)
  const rows = await execute()
  assert.deepEqual(
    rows.map((r) => r.name),
    list.filter((name) => name !== 'Contact 2'),
  )
  assert.deepEqual(rows[0], { name: 'Contact 0', preview: 'Preview', time: '08:30', unread: true })
  assert.equal(pane.scrollTop, 40)
  assert.equal(offsets.filter((offset) => offset === 0).length, 1)
  assert.equal(clicked.mock.callCount(), 0)
})

test('locating an exact WhatsApp row leaves only that verified result in view without clicking', async (t) => {
  const { pane, execute, clicked } = setup(t, names(45))
  const results = await execute('Contact 14')
  assert.ok(results.some((r) => r.name === 'Contact 14'))
  const node = pane.querySelector('span[title="Contact 14"]')!
  assert.ok(node.getBoundingClientRect().top >= 0 && node.getBoundingClientRect().bottom <= 160)
  assert.equal(clicked.mock.callCount(), 0)
})

test('ambiguous or inexact WhatsApp searches never select a chat', async (t) => {
  const list = names(40)
  list[34] = list[3]
  const { pane, execute, clicked } = setup(t, list)
  for (const wanted of ['Contact 3', 'Contact', 'contact 25']) {
    const results = await execute(wanted)
    assert.equal(
      results.some((r) => r.name === wanted),
      false,
    )
    assert.equal(pane.scrollTop, 40)
  }
  assert.equal(clicked.mock.callCount(), 0)
})

test('indexing stops at the bounded size, never opening conversations', async (t) => {
  const { pane, execute, offsets, clicked } = setup(t, names(600))
  const result = await execute()
  assert.equal(result.length, 400)
  assert.equal(offsets.length <= 101, true)
  assert.equal(pane.scrollTop, 40)
  assert.equal(clicked.mock.callCount(), 0)
})

test('cancel scanning if WhatsApp replaces the sidebar or a person takes over scrolling', async (t) => {
  const first = setup(t, names(40))
  first.onMove.run = () => first.pane.remove()
  assert.deepEqual(await first.execute('Contact 18'), [])
  assert.equal(first.offsets.length, 1)
  const second = setup(t, names(40))
  second.onMove.run = () => second.pane.dispatchEvent(new second.window.Event('wheel'))
  assert.deepEqual(await second.execute(), [])
  assert.equal(second.offsets.length, 1)
})

test('invalid origins and routes cannot read or scroll the WhatsApp list', async (t) => {
  for (const url of ['https://web.whatsapp.com.example.org/', 'https://web.whatsapp.com/other']) {
    const { offsets, execute } = setup(t, names(30), 40, url)
    assert.deepEqual(await execute(), [])
    assert.equal(offsets.length, 0)
  }
})

test('a recycled title or reordered list is never returned as a verified target', async (t) => {
  const list = setup(t, names(35))
  list.onMove.run = (offset) => {
    if (offset === Math.round(14 * 20 - 160 / 3))
      list.pane.querySelector('span[title="Contact 14"]')!.setAttribute('title', 'Replaced')
  }
  assert.ok(!(await list.execute('Contact 14')).some((r) => r.name === 'Contact 14'))
  assert.equal(list.pane.scrollTop, 40)
  const reordered = setup(t, names(35))
  reordered.onMove.run = (offset) => {
    if (offset === 128)
      reordered.pane.querySelector('span[title="Contact 7"]')!.setAttribute('title', 'Moved')
  }
  assert.deepEqual(await reordered.execute(), [])
  assert.equal(reordered.pane.scrollTop, 40)
})
