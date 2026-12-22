import type { ChatSite } from './direct.ts'

export type SendStatus =
  | 'ready'
  | 'matching-draft'
  | 'draft-changed'
  | 'submitted'
  | 'unconfirmed'
  | 'wrong-chat'
  | 'draft-exists'
  | 'unavailable'
  | 'not-inserted'

export type DraftOptions = { candidate?: string; resume?: boolean }

// Chrome serializes this function alone. A null text always means read-only,
// even when comparing a local draft to an existing provider draft.
export async function sendInThread(
  site: ChatSite,
  target: { name: string; path?: string; threadKey?: string; anchor?: string },
  text: string | null,
  options: DraftOptions = {},
): Promise<SendStatus> {
  const wa = site === 'whatsapp'
  const ig = site === 'instagram'
  const { origin, pathname } = location
  const path = pathname.replace(/\/$/, '')
  if (
    !target.name.trim() ||
    (wa
      ? origin !== 'https://web.whatsapp.com' || pathname !== '/' || !target.anchor?.trim()
      : ig
        ? origin !== 'https://www.instagram.com' ||
          !/^\/direct\/t\/[\w-]+$/.test(path) ||
          target.threadKey !== path
        : site !== 'x' ||
          origin !== 'https://x.com' ||
          !/^\/i\/chat\/[\w:-]+$/.test(path) ||
          target.path !== pathname ||
          (target.threadKey !== undefined && target.threadKey !== path))
  )
    return 'wrong-chat'

  const selector = wa ? '#main' : 'main'
  const main = document.querySelector(selector)
  if (!main) return 'wrong-chat'
  const root =
    site === 'x'
      ? ([main, ...main.querySelectorAll('*')].find((el) =>
          el.shadowRoot?.querySelector('[role=listbox]'),
        )?.shadowRoot ?? main)
      : main
  const visible = (node: Element) =>
    node.isConnected &&
    !node.closest('[hidden],[inert],[aria-hidden=true],[role=dialog]') &&
    node.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  const label = (node?: HTMLElement | null) => (node && visible(node) ? node.innerText.trim() : '')
  function selected() {
    if (
      origin !== location.origin ||
      pathname !== location.pathname ||
      document.querySelector(selector) !== main
    )
      return false
    if (wa) {
      const title =
        root.querySelector<HTMLElement>('[data-testid=conversation-info-header-chat-title-name]') ??
        root.querySelector<HTMLElement>('header span[title]')
      if (label(title) !== target.name) return false
      // WhatsApp has no per-chat pathname and contact names can collide.
      let anchored = false
      const peers = new Set<string>()
      for (const row of root.querySelectorAll(
        '[data-testid=conversation-panel-messages] [role=row],.message-in,.message-out',
      )) {
        if (!visible(row) || row.closest('[data-testid=quoted-message]')) continue
        const content = (selector: string) =>
          [...row.querySelectorAll(selector)].find(
            (n) => visible(n) && !n.closest('[data-testid=quoted-message]'),
          )
        const node = content('[data-pre-plain-text]') ?? content('img')
        const id = node?.closest('[data-id]')?.getAttribute('data-id')
        if (!id) continue
        if (id === target.anchor) anchored = true
        const peer = id.match(/^(?:true|false)_([^_]+@[^_]+)_/i)?.[1]
        if (peer) peers.add(peer)
      }
      return anchored && peers.size <= 1
    }
    if (ig) return label([...root.querySelectorAll<HTMLElement>('h2')].at(-1)) === target.name
    const options = [...root.querySelectorAll('[role=listbox] a[role=option]')]
    const current = options.filter((el) => el.getAttribute('href') === pathname)
    return (
      current.length === 1 &&
      !options.some((el) => el !== current[0] && el.getAttribute('aria-selected') === 'true') &&
      label(current[0].parentElement).split('\n')[0].trim() === target.name &&
      !!root.querySelector('[role=log]')
    )
  }
  if (!selected()) return 'wrong-chat'
  if (text !== null && (!text.trim() || text.length > 4000 || text.includes('\0')))
    return 'not-inserted'
  // Lexical can discard the final empty paragraph. Keep all internal
  // whitespace and line breaks significant, including multiple blank lines.
  const normalize = (value: string) => value.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  const expected = normalize(text ?? options.candidate ?? '')

  const editors = [
    ...root.querySelectorAll<HTMLElement>(
      wa
        ? 'footer [role=textbox][contenteditable=true][data-testid=conversation-compose-box-input]'
        : ig
          ? '[role=textbox][contenteditable=true][aria-placeholder]'
          : 'form[data-testid=dm-composer-form] textarea[data-testid=dm-composer-textarea]',
    ),
  ].filter(
    (node) =>
      visible(node) &&
      !node.closest(
        '[role=article],[role=log],[role=listbox],[role=search],[role=navigation],header',
      ),
  )
  if (editors.length !== 1) return 'unavailable'
  const editor = editors[0]
  // Stop at the composer. A Send control in the conversation history, a
  // search overlay or a different panel must never be a fallback target.
  const bar = wa
    ? editor.closest('footer')
    : ig
      ? editor.parentElement?.parentElement
      : editor.closest('form')?.parentElement
  if (!bar || bar === root || bar.querySelector('h2,[role=article],[role=log],header'))
    return 'unavailable'
  const scope = bar
  const disabled = (node: Element) =>
    !!node.closest(
      '[disabled],[readonly],[aria-disabled=true],[aria-readonly=true],[aria-busy=true]',
    )
  const ready = () => scope.contains(editor) && visible(editor) && !disabled(editor)
  const pending = () =>
    !!scope.querySelector(
      'img,video,audio,canvas,[role=listbox],[role=menu],[data-testid=quoted-message],[data-testid*=attachment-preview],[data-testid*=reply-preview],[aria-label="Cancel reply" i],[aria-label="Remove attachment" i],[data-mention-id],[data-lexical-mention]',
    ) ||
    [...scope.querySelectorAll<HTMLInputElement>('input[type=file]')].some(
      (node) => node.files?.length,
    )
  function sendButtons() {
    return [...scope.querySelectorAll<HTMLElement>('button,[role=button]')].filter(
      (node) =>
        visible(node) &&
        !disabled(node) &&
        !node.contains(editor) &&
        !editor.contains(node) &&
        !node.closest('a[href],[role=menu]') &&
        (/^(?:send|enviar)(?: message| mensaje)?$/i.test(
          node.getAttribute('aria-label') ||
            label(node) ||
            node.querySelector('svg')?.getAttribute('aria-label') ||
            '',
        ) ||
          (wa && node.querySelector('[data-icon=send],[data-icon=wds-ic-send-filled]')) ||
          (site === 'x' && node.dataset.testid === 'dm-composer-send-button')),
    )
  }

  // Compare literal text, including spaces and soft breaks. A browser leaves
  // a single <br> in an empty contenteditable paragraph to hold the caret.
  function plain(node: Node): string {
    if (node.nodeType === 3) return node.textContent ?? ''
    if (node.nodeName === 'BR') return node.parentNode?.childNodes.length === 1 ? '' : '\n'
    return [...node.childNodes]
      .map(
        (child, index) =>
          (index && (child.nodeName === 'P' || child.nodeName === 'DIV') ? '\n' : '') +
          plain(child),
      )
      .join('')
  }
  function outgoing() {
    const bodies = root.querySelectorAll<HTMLElement>(
      wa
        ? ':is(.message-out,[role=row]) [data-pre-plain-text] :is([data-testid=selectable-text],span.selectable-text)'
        : ig
          ? '[role=group] [role=article] :is(div,span)[dir=auto]'
          : '[role=log] [data-testid^="message-text-"]',
    )
    return [...bodies].filter((node) => {
      if (
        !visible(node) ||
        node.closest('[data-testid=quoted-message]') ||
        normalize(plain(node)) !== expected
      )
        return false
      if (wa)
        return !!(
          node.closest('.message-out') ||
          node.closest('[role=row]')?.querySelector('[data-icon=tail-out]')
        )
      const box = node.getBoundingClientRect()
      const container = node.closest(ig ? '[role=group]' : '[role=log]')!.getBoundingClientRect()
      return box.left - container.left > container.right - box.right
    }).length
  }
  // Background tabs can throttle animation frames. Watch the chat DOM for
  // the service's own actions, never poll a button by clicking it again.
  async function until(done: () => boolean, timeout: number) {
    if (done()) return
    await new Promise<void>((resolve) => {
      const stop = () => {
        observer.disconnect()
        window.clearTimeout(timer)
        resolve()
      }
      const observer = new window.MutationObserver(() => {
        if (done()) stop()
      })
      const timer = window.setTimeout(stop, timeout)
      observer.observe(root, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
      })
    })
  }
  const textarea = editor instanceof window.HTMLTextAreaElement ? editor : null
  const value = () => (textarea ? textarea.value : plain(editor))
  const hasDraft = () => !!value() || pending() || sendButtons().length !== 0
  if (!ready()) return 'unavailable'
  const matchesDraft = () =>
    !!expected.trim() && !pending() && normalize(value()) === expected && sendButtons().length === 1
  if (text === null) {
    if (!hasDraft()) return 'ready'
    return matchesDraft() ? 'matching-draft' : 'draft-exists'
  }
  // A resume may only use the text that's already there. If the service
  // cleared the field meanwhile, don't reinsert a possibly sent message.
  const focused = () => (editor.getRootNode() as Document | ShadowRoot).activeElement === editor
  if (options.resume) {
    if (!matchesDraft()) return 'draft-changed'
  } else {
    if (hasDraft()) return 'draft-exists'
    editor.focus({ preventScroll: true })
    if (!selected()) return 'wrong-chat'
    if (!focused() || !ready()) return 'unavailable'
    if (hasDraft()) return 'draft-exists'

    const notify = () =>
      editor.dispatchEvent(
        new window.InputEvent('input', {
          bubbles: true,
          composed: true,
          inputType: 'insertText',
          data: expected,
        }),
      )
    if (textarea) {
      // Use the native setter so React sees the change on the input event.
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value',
      )?.set
      if (!setter) return 'unavailable'
      setter.call(textarea, expected)
      notify()
    } else {
      const selection = window.getSelection()
      if (!selection) return 'unavailable'
      selection.collapse(editor.querySelector('p') ?? editor, 0)
      if (!selected()) return 'wrong-chat'
      if (!ready() || !focused() || !editor.contains(selection.anchorNode)) return 'unavailable'
      if (hasDraft()) return 'draft-exists'
      if (!document.execCommand?.('insertText', false, expected) && !value()) {
        // Never patch a framework editor's private model, nor replace existing
        // elements when the native editing command was rejected.
        if (!selected()) return 'wrong-chat'
        if (
          !focused() ||
          !ready() ||
          hasDraft() ||
          editor.childNodes.length ||
          editor.hasAttribute('data-lexical-editor')
        )
          return 'not-inserted'
        editor.append(document.createTextNode(expected))
        notify()
      }
    }

    await until(() => sendButtons().length > 0 || !selected() || !ready(), 1600)
  }
  if (!selected()) return 'wrong-chat'
  if (!ready() || (!options.resume && !focused()) || normalize(value()) !== expected)
    return 'not-inserted'
  if (pending()) return 'draft-exists'
  const buttons = sendButtons()
  if (buttons.length !== 1) return 'unavailable'
  const before = outgoing()
  if (!selected()) return 'wrong-chat'
  try {
    buttons[0].click()
    const confirmed = () => ready() && !value() && selected() && outgoing() > before
    await until(confirmed, 3200)
    if (confirmed()) return 'submitted'
  } catch {
    // The service may already have accepted the click. Never retry here.
  }
  return 'unconfirmed'
}
