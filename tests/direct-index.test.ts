import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Script } from 'node:vm'
import { Window } from 'happy-dom'
import { scanDirectList } from '../src/directIndex.ts'
import type { Preview } from '../src/direct.ts'

// The source reuses a small number of rows while the sidebar is scrolled.
// Run the exact serialized function that chrome.scripting receives.
function setup(
  t: TestContext,
  site: 'instagram' | 'x',
  names: string[],
  url = site === 'instagram'
    ? 'https://www.instagram.com/direct/t/124/'
    : 'https://x.com/i/chat/123',
) {
  const window = new Window({
    url,
    width: 800,
    height: 540,
    settings: { enableImageFileLoading: false },
  })
  const { document, location, HTMLElement } = window
  t.after(() => window.close())
  document.body.innerHTML = '<main><div></div></main>'
  const host = document.querySelector('main div')!
  const root = site === 'x' ? host.attachShadow({ mode: 'open' }) : host
  root.innerHTML = `
    <section role="${site === 'instagram' ? 'navigation' : 'listbox'}">
      <div id="list" style="overflow-y:auto"></div>
    </section>
    <div id="conversation" role="log" style="overflow-y:auto">
      <div role="button" tabindex="0"><img><span dir="auto">Author</span><span dir="auto">Never read</span></div>
    </div>`
  const pane = root.querySelector('#list')!
  const log = root.querySelector('#conversation')!
  const view = 360
  let offset = 48
  const offsets: number[] = []
  const clicked = t.mock.fn()
  pane.addEventListener('click', clicked)
  pane.addEventListener('pointerdown', clicked)
  const onMove = { run: (_offset: number) => {} }
  const paint = () => {
    const first = Math.max(0, Math.floor(offset / 60) - 2)
    const rendered = names
      .slice(first, first + 12)
      .map((name, i) => {
        const index = first + i
        if (!name) return '<div role="presentation"></div>'
        return site === 'x'
          ? `<div data-top="${index * 60}"><a role="option" href="/i/chat/${index}"></a><div>${name}</div><div>2h</div><div>Text</div></div>`
          : `<div data-top="${index * 60}" role="button" tabindex="0"><img src="https://example.org/image">
        <span dir="auto">${name}</span><span dir="auto">Text</span><span dir="auto">2h</span>
        <i aria-label="Unread"></i></div>`
      })
      .join('')
    pane.innerHTML = site === 'x' ? `<ul>${rendered}</ul>` : rendered
  }
  Object.defineProperties(pane, {
    clientHeight: { value: view },
    scrollHeight: { get: () => names.length * 60 },
    scrollTop: {
      get: () => offset,
      set: (value: number) => {
        offset = value
        offsets.push(value)
        paint()
        onMove.run(value)
      },
    },
  })
  Object.defineProperties(log, {
    clientHeight: { value: view },
    scrollHeight: { value: 2000 },
    scrollTop: { get: () => 50, set: () => assert.fail('never scroll the active conversation') },
  })
  t.mock.method(HTMLElement.prototype, 'checkVisibility', () => true)
  t.mock.method(HTMLElement.prototype, 'getBoundingClientRect', function (this: Element) {
    const row = this.closest('[data-top]')
    return new window.DOMRect(
      5,
      65 + (row ? Number(row.getAttribute('data-top')) - offset : 0),
      280,
      row ? 60 : view,
    )
  })
  paint()
  const run = async (wanted?: { name: string; path?: string }): Promise<Preview[]> =>
    structuredClone(
      await new Script('(' + scanDirectList.toString() + ')(site, wanted)').runInNewContext({
        window,
        document,
        location,
        site,
        wanted,
      }),
    )
  return { run, pane, offsets, window, clicked, onMove }
}

const names = (n: number) => Array.from({ length: n }, (_, i) => 'Contact ' + i)
test('Instagram discovery reads recycled rows and restores the original position', async (t) => {
  const list = names(36)
  const { run, pane, clicked } = setup(t, 'instagram', list)
  const all = await run()
  assert.deepEqual(
    all.map((row) => row.name),
    list,
  )
  assert.deepEqual(all[0], { name: 'Contact 0', time: '2h', preview: 'Text', unread: true })
  assert.equal(pane.scrollTop, 48)
  assert.equal(clicked.mock.callCount(), 0)
})
test('an indexed Instagram title must be unique and exactly match after returning to its row', async (t) => {
  const list = names(40)
  list[32] = list[1]
  const { run, pane, clicked } = setup(t, 'instagram', list)
  assert.ok(!(await run()).some((r) => r.name === list[1]))
  for (const name of [list[1], 'contact 34', 'Contact']) {
    assert.deepEqual(await run({ name }), [])
    assert.equal(pane.scrollTop, 48)
  }
  const target = await run({ name: list[23] })
  assert.equal(target.length, 1)
  assert.equal(target[0].name, list[23])
  const pos = pane.querySelector('[data-top="1380"]')!.getBoundingClientRect()
  assert.ok(pos.top >= 65 && pos.bottom <= 425)
  assert.equal(clicked.mock.callCount(), 0)
})
test('X Chat scans the shadow inbox and positions the matching path, preserving equal names', async (t) => {
  const list = names(31)
  list[25] = list[3]
  const { run, pane, clicked } = setup(t, 'x', list)
  const rows = await run()
  assert.deepEqual(
    rows.map((r) => r.name),
    list,
  )
  assert.equal(rows[25].path, '/i/chat/25')
  assert.equal(rows[25].preview, 'Text')
  assert.equal(pane.scrollTop, 48)
  assert.deepEqual(await run({ name: list[3] }), [])
  assert.deepEqual(await run({ name: list[4], path: '/i/chat/25' }), [])
  const target = await run({ name: list[3], path: '/i/chat/25' })
  assert.deepEqual(target, [rows[25]])
  assert.ok(pane.scrollTop >= 20 * 60)
  assert.equal(clicked.mock.callCount(), 0)
})
test('scans never run against requests, unrelated pages or wrong origins', async (t) => {
  for (const url of [
    'https://www.instagram.com/direct/requests/',
    'https://www.instagram.com.example.org/direct/inbox/',
    'https://x.com/home',
  ]) {
    const { run, offsets } = setup(
      t,
      url.startsWith('https://x.') ? 'x' : 'instagram',
      names(20),
      url,
    )
    assert.deepEqual(await run(), [])
    assert.deepEqual(offsets, [])
  }
})
test('a replaced pane or manual interaction cancels scrolling, and a stale title cannot be targeted', async (t) => {
  const replaced = setup(t, 'x', names(30))
  replaced.onMove.run = () => replaced.pane.remove()
  assert.deepEqual(await replaced.run(), [])
  assert.equal(replaced.offsets.length, 1)
  const manual = setup(t, 'instagram', names(30))
  manual.onMove.run = () => manual.pane.dispatchEvent(new manual.window.Event('wheel'))
  assert.deepEqual(await manual.run(), [])
  assert.equal(manual.offsets.length, 1)
  const stale = setup(t, 'instagram', names(30))
  stale.onMove.run = (offset) => {
    if (offset === 12 * 60 - 96)
      stale.pane.querySelector('[data-top="720"] span')!.textContent = 'Changed'
  }
  assert.deepEqual(await stale.run({ name: 'Contact 12' }), [])
  assert.equal(stale.pane.scrollTop, 48)
})
test('stop at 400 conversations and restore the list', async (t) => {
  const { run, pane } = setup(t, 'x', names(500))
  assert.equal((await run()).length, 400)
  assert.equal(pane.scrollTop, 48)
})

test('a delayed page at the old end of the list is discovered before restoring the sidebar', async (t) => {
  const list = names(15)
  const { run, pane, window, onMove } = setup(t, 'instagram', list)
  onMove.run = (offset) => {
    if (offset === 15 * 60 - 360 && list.length === 15) {
      window.setTimeout(() => {
        list.push(...names(30).slice(15))
        pane.appendChild(window.document.createElement('span'))
      }, 125)
    }
  }
  const rows = await run()
  assert.deepEqual(
    rows.map((row) => row.name),
    names(30),
  )
  assert.equal(pane.scrollTop, 48)
})

test('X keeps discovered paths as estimated list heights shrink during scrolling', async (t) => {
  // Extra footer space disappears when X measures the final rows.
  const list = [...names(20), '']
  const { run, pane, onMove } = setup(t, 'x', list)
  let changed = false
  onMove.run = (offset) => {
    if (!changed && offset >= 21 * 60 - 360) {
      changed = true
      list.pop()
      pane.scrollTop = offset - 60
    }
  }
  const rows = await run()
  assert.equal(changed, true)
  assert.equal(rows.length, 20)
  assert.equal(rows.at(-1)?.path, '/i/chat/19')
  assert.equal(pane.scrollTop, 48)
})
