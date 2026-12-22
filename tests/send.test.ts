import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Script } from 'node:vm'
import { Window } from 'happy-dom'
import { sendInThread, type SendStatus } from '../src/send.ts'
import type { ChatSite } from '../src/direct.ts'

const pages = {
  whatsapp: {
    url: 'https://web.whatsapp.com/',
    target: { name: 'Contact', anchor: 'false_fixture@test_1' },
    html: `<header><span title="Contact">Contact</span></header>
      <div id="history" data-testid="conversation-panel-messages">
        <div role="row" data-id="false_fixture@test_1"><div data-pre-plain-text="">Old</div></div>
      </div>
      <footer id="bar"><div id="editor" data-testid="conversation-compose-box-input" role="textbox"
        contenteditable="true" data-lexical-editor="true"><p><br></p></div></footer>`,
    button: '<button><span data-icon="wds-ic-send-filled"></span></button>',
    bubble:
      '<div class="message-out"><div data-pre-plain-text=""><span class="selectable-text" data-right></span></div></div>',
  },
  instagram: {
    url: 'https://www.instagram.com/direct/t/42/',
    target: { name: 'Contact', threadKey: '/direct/t/42' },
    html: `<h2>Contact</h2><div id="history" role="group"></div>
      <div id="bar"><div><div id="editor" contenteditable="true" role="textbox"
        aria-placeholder="Message..."><p><br></p></div></div>
        <div role="button"><svg aria-label="Choose an emoji"></svg></div></div>`,
    button: '<div role="button">Enviar</div>',
    bubble: '<div role="article"><span dir="auto" data-right></span></div>',
  },
  x: {
    url: 'https://x.com/i/chat/123-456',
    target: { name: 'Contact', path: '/i/chat/123-456', threadKey: '/i/chat/123-456' },
    html: `<div role="listbox"><div><a role="option" href="/i/chat/123-456"></a><div>Contact</div></div></div>
      <div id="history" role="log"></div><div id="bar">
        <form data-testid="dm-composer-form"><div data-testid="dm-composer-input-container">
          <textarea data-testid="dm-composer-textarea" id="editor"></textarea></div></form>
        <button data-testid="dm-composer-voice-button">Voice</button></div>`,
    button: '<button data-testid="dm-composer-send-button"></button>',
    bubble: '<div data-testid="message-text-2" data-right></div>',
  },
}

function fixture(t: TestContext, site: ChatSite) {
  const page = pages[site]
  const window = new Window({
    url: page.url,
    settings: { enableJavaScriptEvaluation: false, enableImageFileLoading: false },
  })
  t.after(() => window.happyDOM.close())
  const { document, location, HTMLElement } = window
  HTMLElement.prototype.checkVisibility = () => true
  HTMLElement.prototype.getBoundingClientRect = function () {
    return new window.DOMRect(
      this.hasAttribute('data-right') ? 300 : 0,
      10,
      this.id === 'history' ? 500 : 100,
      40,
    )
  }
  document.body.innerHTML = '<main id="main"><div id="host"></div></main>'
  const host = document.getElementById('host')!
  const root = site === 'x' ? host.attachShadow({ mode: 'open' }) : host
  root.innerHTML = page.html + '<button id="unrelated">Send</button>'
  const editor = root.querySelector('#editor')!
  const bar = root.querySelector('#bar')!
  const history = root.querySelector('#history')!
  const stats = {
    inputs: 0,
    clicks: 0,
    unrelated: 0,
    keys: 0,
    clear: true,
    acknowledge: true,
    button: true,
    text: '',
  }
  root.querySelector('#unrelated')!.addEventListener('click', () => stats.unrelated++)
  editor.addEventListener('keydown', () => stats.keys++)
  const addBubble = (text: string) => {
    history.insertAdjacentHTML('beforeend', page.bubble)
    Array.from(history.querySelectorAll('[data-right]')).at(-1)!.textContent = text
  }
  editor.addEventListener('input', () => {
    stats.inputs++
    stats.text =
      editor instanceof window.HTMLTextAreaElement
        ? editor.value
        : [...editor.childNodes].map((n) => n.textContent).join('\n')
    if (!stats.button) return
    bar.insertAdjacentHTML('beforeend', page.button)
    bar.lastElementChild!.addEventListener('click', () => {
      stats.clicks++
      if (stats.clear) {
        if (editor instanceof window.HTMLTextAreaElement) editor.value = ''
        else editor.innerHTML = '<p><br></p>'
      }
      if (stats.acknowledge) addBubble(stats.text)
    })
  })
  Object.assign(document, {
    execCommand(command: string, _ui: boolean, value: string) {
      assert.equal(command, 'insertText')
      assert.equal(document.activeElement, editor)
      editor.replaceChildren(
        ...value.split('\n').map((line) => {
          const p = document.createElement('p')
          p.textContent = line
          return p
        }),
      )
      editor.dispatchEvent(new window.InputEvent('input', { data: value, bubbles: true }))
      return true
    },
  })
  const setTimer = window.setTimeout.bind(window)
  Object.assign(window, {
    setTimeout: (fn: () => void, ms: number) => setTimer(fn, Math.min(ms, 35)),
  })
  const run = (
    text: string | null = 'Hello',
    patch: Partial<Parameters<typeof sendInThread>[1]> = {},
    options: Parameters<typeof sendInThread>[3] = {},
  ): Promise<SendStatus> =>
    new Script('(' + sendInThread.toString() + ')(...args)').runInNewContext({
      window,
      document,
      location,
      args: [site, { ...page.target, ...patch }, text, options],
    })
  return { run, stats, editor, bar, root, document, window, addBubble }
}

for (const site of ['whatsapp', 'instagram', 'x'] as const) {
  test(
    site + ' probe does not focus or edit, then one scoped click submits literal multiline text',
    async (t) => {
      const { run, stats, root, document, editor } = fixture(t, site)
      const before = root.innerHTML
      assert.equal(await run(null), 'ready')
      assert.equal(root.innerHTML, before)
      assert.notEqual(document.activeElement, editor)
      const text = '  ¡Hola! 🐦 <tag>\n\nsecond line  '
      assert.equal(await run(text), 'submitted')
      assert.equal(stats.text, text)
      assert.equal(stats.inputs, 1)
      assert.equal(stats.clicks, 1)
      assert.equal(stats.unrelated + stats.keys, 0)
    },
  )

  test(
    site + ' refuses a mismatched contact or missing stable identity before input',
    async (t) => {
      const { run, stats } = fixture(t, site)
      assert.equal(await run('Hi', { name: 'Someone else' }), 'wrong-chat')
      assert.equal(
        await run('Hi', { anchor: undefined, threadKey: undefined, path: undefined }),
        'wrong-chat',
      )
      assert.equal(
        await run('Hi', { anchor: 'wrong', threadKey: '/wrong', path: '/wrong' }),
        'wrong-chat',
      )
      assert.equal(stats.inputs + stats.clicks, 0)
    },
  )

  test(site + ' removes only trailing line breaks and preserves multiline text', async (t) => {
    const { run, stats } = fixture(t, site)
    assert.equal(await run('First\n\nSecond\r\n'), 'submitted')
    assert.equal(stats.text, 'First\n\nSecond')
    assert.equal(stats.clicks, 1)
  })

  test(
    site + ' recognizes an existing matching draft without editing, then sends it only on request',
    async (t) => {
      const { run, stats, editor, window, bar } = fixture(t, site)
      if (editor instanceof window.HTMLTextAreaElement) editor.value = 'Existing'
      else editor.innerHTML = '<p><span>Existing</span></p>'
      editor.dispatchEvent(new window.Event('input', { bubbles: true }))
      const compare = (candidate: string) => run(null, {}, { candidate })
      assert.equal(await run(null), 'draft-exists')
      assert.equal(await compare('Existing\n'), 'matching-draft')
      assert.equal(await compare('Exist\ning'), 'draft-exists')
      assert.equal(await run('Existing'), 'draft-exists')
      assert.equal(await run('Something else', {}, { resume: true }), 'draft-changed')
      bar.insertAdjacentHTML('beforeend', '<img alt="Attachment">')
      assert.equal(await compare('Existing'), 'draft-exists')
      assert.equal(await run('Existing', {}, { resume: true }), 'draft-changed')
      bar.lastElementChild!.remove()
      assert.equal(stats.clicks, 0)
      assert.equal(await run('Existing\n', {}, { resume: true }), 'submitted')
      assert.equal(stats.clicks, 1)
      assert.equal(stats.inputs, 1)
      assert.equal(await run('Existing', {}, { resume: true }), 'draft-changed')
      assert.equal(stats.clicks, 1)
      assert.equal(stats.inputs, 1)
    },
  )

  test(site + ' leaves existing drafts and pending media untouched', async (t) => {
    const { run, stats, editor, bar, window } = fixture(t, site)
    if (editor instanceof window.HTMLTextAreaElement) editor.value = '  '
    else editor.textContent = '  '
    assert.equal(await run(null), 'draft-exists')
    assert.equal(await run(), 'draft-exists')
    if (editor instanceof window.HTMLTextAreaElement) {
      assert.equal(editor.value, '  ')
      editor.value = ''
    } else {
      assert.equal(editor.textContent, '  ')
      editor.textContent = ''
    }
    bar.insertAdjacentHTML('beforeend', '<img alt="Attachment">')
    assert.equal(await run(), 'draft-exists')
    assert.equal(stats.inputs + stats.clicks, 0)
  })

  test(site + ' rechecks the selected thread after insertion and before clicking', async (t) => {
    const { run, stats, editor, root } = fixture(t, site)
    editor.addEventListener('input', () =>
      root.querySelector('[data-id],h2,[role=option]')!.remove(),
    )
    assert.equal(await run(), 'wrong-chat')
    assert.equal(stats.inputs, 1)
    assert.equal(stats.clicks, 0)
  })
}

test('rejects blank and oversized messages and preserves a draft loaded on focus', async (t) => {
  const { run, stats, editor } = fixture(t, 'whatsapp')
  for (const text of ['', '  ', 'a'.repeat(4001)]) assert.equal(await run(text), 'not-inserted')
  editor.addEventListener('focus', () => {
    editor.textContent = 'Keep this'
  })
  assert.equal(await run(), 'draft-exists')
  assert.equal(editor.textContent, 'Keep this')
  assert.equal(stats.inputs + stats.clicks, 0)
})

test('changed editor content and a missing send control never trigger a click or Enter', async (t) => {
  const a = fixture(t, 'instagram')
  a.editor.addEventListener('input', () => {
    a.editor.textContent = 'Changed'
  })
  assert.equal(await a.run(), 'not-inserted')
  assert.equal(a.stats.clicks, 0)
  const b = fixture(t, 'x')
  b.stats.button = false
  assert.equal(await b.run(), 'unavailable')
  assert.equal(b.stats.clicks + b.stats.unrelated + b.stats.keys, 0)
})

test('plain empty editor fallback cannot replace a framework draft', async (t) => {
  const a = fixture(t, 'instagram')
  a.editor.replaceChildren()
  Object.assign(a.document, { execCommand: () => false })
  assert.equal(await a.run(), 'submitted')
  const b = fixture(t, 'whatsapp')
  Object.assign(b.document, { execCommand: () => false })
  assert.equal(await b.run(), 'not-inserted')
  assert.equal(b.stats.inputs + b.stats.clicks, 0)
})

test('a stale matching bubble or uncleared composer leaves the single click unconfirmed', async (t) => {
  const a = fixture(t, 'instagram')
  a.addBubble('Hello')
  a.stats.acknowledge = false
  assert.equal(await a.run(), 'unconfirmed')
  assert.equal(a.stats.clicks, 1)
  const b = fixture(t, 'whatsapp')
  b.stats.clear = false
  assert.equal(await b.run(), 'unconfirmed')
  assert.equal(b.stats.clicks, 1)
})

test('a photo-only WhatsApp anchor works unless the visible rows mix chat IDs', async (t) => {
  const { run, root, stats } = fixture(t, 'whatsapp')
  root.querySelector('[data-id]')!.innerHTML = '<img alt="Shared photo">'
  assert.equal(await run(null), 'ready')
  root
    .querySelector('#history')!
    .insertAdjacentHTML(
      'beforeend',
      '<div role="row" data-id="true_different@test_2"><div data-pre-plain-text="">Other</div></div>',
    )
  assert.equal(await run(), 'wrong-chat')
  assert.equal(stats.inputs, 0)
})

test('waits for a delayed Send button and a newly rendered outgoing message', async (t) => {
  const { run, bar, editor, window, stats, addBubble } = fixture(t, 'x')
  stats.acknowledge = false
  editor.addEventListener('input', () => {
    const button = bar.lastElementChild!
    button.setAttribute('disabled', '')
    window.setTimeout(() => button.removeAttribute('disabled'), 2)
    button.addEventListener('click', () => window.setTimeout(() => addBubble(stats.text), 2))
  })
  assert.equal(await run('a'.repeat(4000)), 'submitted')
  assert.equal(stats.clicks, 1)
})

test('ambiguous send controls or an open mention picker prevent clicking', async (t) => {
  for (const additional of ['<button>Send</button>', '<div role="listbox"></div>']) {
    const { run, editor, bar, stats } = fixture(t, 'instagram')
    editor.addEventListener('input', () => bar.insertAdjacentHTML('beforeend', additional))
    assert.notEqual(await run('Ask @contact'), 'submitted')
    assert.equal(stats.clicks, 0)
  }
})

test('even a complete composer on the wrong service origin cannot be used', async (t) => {
  for (const site of ['whatsapp', 'instagram', 'x'] as const) {
    const { run, window, stats } = fixture(t, site)
    window.happyDOM.setURL('https://example.org' + window.location.pathname)
    assert.equal(await run(), 'wrong-chat')
    assert.equal(stats.inputs, 0)
  }
})

test('X rejects a matching URL while another conversation is still selected', async (t) => {
  const { run, root, stats } = fixture(t, 'x')
  root
    .querySelector('[role=listbox]')!
    .insertAdjacentHTML(
      'beforeend',
      '<a role="option" aria-selected="true" href="/i/chat/456-789"></a>',
    )
  assert.equal(await run(), 'wrong-chat')
  assert.equal(stats.inputs, 0)
})
