import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { ChevronDown, Plus, Send } from 'lucide-react'
import { Action, Brand } from './ui'
import { useApp } from './state'
import { labels } from './LivePanel'
import { connectorBuild, type ReplyProof } from './live'
import { checkComposer, sendText } from './personal'
import { identity, type Identity } from './people'
import { postFromUrl } from './embeds'
import type { SendStatus } from './send'
import type { ChatRow } from './direct'

type Draft = { text: string; status?: SendStatus | 'sending' }
export type Drafts = Record<string, Draft>
export type DraftWriter = Dispatch<SetStateAction<Drafts>>
type Props = {
  recipient: ChatRow
  name: string
  tab: number
  rows: ChatRow[]
  unavailable: Identity[]
  choose: (value: string) => void
  proof?: ReplyProof
  threadKey?: string
  drafts: Drafts
  write: DraftWriter
  refresh: (id: string) => void
  busy: boolean
}

export function Composer({
  recipient,
  name,
  rows,
  unavailable,
  choose,
  tab,
  proof,
  threadKey,
  drafts,
  write,
  refresh,
  busy,
}: Props) {
  const { live, notify } = useApp()
  const site = recipient.site
  const destination = (r: ChatRow) =>
    rows.some((other) => other !== r && other.site === r.site)
      ? labels[r.site] + ' · ' + r.name
      : labels[r.site]
  const label = destination(recipient)
  const id = identity(recipient).id
  // Display names can be reused. Keep a draft with its verified thread.
  const draftKey = JSON.stringify([id, threadKey ?? tab])
  const { text = '', status } = drafts[draftKey] ?? {}
  const [adding, add] = useState(false)
  const [check, setCheck] = useState<SendStatus>()
  const [matching, setMatching] = useState<string>()
  const locked = useRef(false)
  const sending = status === 'sending'
  const supported = live?.state?.build === connectorBuild
  const { name: title, path } = recipient
  const target = { name: title, path, tab }
  // Compare only when a draft already exists. The read-only probe returns
  // a status, never the source draft. A click rechecks the text and recipient.
  const comparing = check === 'draft-exists' || check === 'matching-draft'
  const candidate = comparing && text.trim() && text.length <= 4000 ? text : undefined
  useEffect(() => {
    if (!supported || !proof || sending) {
      setCheck(undefined)
      setMatching(undefined)
      return
    }
    let stopped = false
    let timer: number
    const inspect = async () => {
      const result = await checkComposer(site, { name: title, path, tab }, proof, candidate).catch(
        () => 'unavailable' as const,
      )
      if (stopped) return
      setCheck(result)
      setMatching(result === 'matching-draft' ? candidate : undefined)
      if (result !== 'ready' && result !== 'matching-draft')
        timer = window.setTimeout(inspect, 5000)
    }
    if (candidate) timer = window.setTimeout(inspect, 180)
    else void inspect()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [site, title, path, tab, proof, supported, sending, candidate])
  const resume = check === 'matching-draft' && matching === text
  const ready =
    supported &&
    proof &&
    (check === 'ready' || resume) &&
    !busy &&
    !sending &&
    status !== 'unconfirmed' &&
    status !== 'draft-changed' &&
    !!text.trim() &&
    text.length <= 4000
  function update(value: string) {
    if (!locked.current && !sending) write((old) => ({ ...old, [draftKey]: { text: value } }))
  }
  async function send() {
    if (!ready || !proof || locked.current || document.hidden) return
    locked.current = true
    write((old) => ({ ...old, [draftKey]: { text, status: 'sending' } }))
    let result: SendStatus
    try {
      result = await sendText(site, target, proof, text, resume)
    } catch {
      // Losing the response is ambiguous. Replaying could send a duplicate.
      result = 'unconfirmed'
    } finally {
      locked.current = false
    }
    write((old) => {
      if (old[draftKey]?.text !== text || old[draftKey]?.status !== 'sending') return old
      return { ...old, [draftKey]: { text: result === 'submitted' ? '' : text, status: result } }
    })
    if (result === 'submitted') refresh(id)
  }
  const info = () => {
    if (!supported) return 'Update Ito Connector and reload Ito to send messages.'
    if (sending) return 'Sending via ' + label + '…'
    if (status === 'unconfirmed')
      return 'Send unconfirmed. Check ' + label + ' before trying again.'
    if (!proof) return 'Waiting for a verified message in ' + label + '.'
    if (status === 'draft-changed')
      return 'Draft changed in ' + label + '. Check it before sending.'
    if (resume) return 'Matches your ' + label + ' draft · ⌘ Enter to send'
    if (comparing) return 'Finish the draft or attachment in ' + label + ' first.'
    if (check === 'wrong-chat' || status === 'wrong-chat')
      return 'Check the selected chat in ' + label + '.'
    if (check === 'unavailable' || status === 'unavailable' || status === 'not-inserted')
      return 'Couldn’t use the composer. Check the draft in ' + label + '.'
    if (status === 'submitted') return 'Submitted to ' + label + '.'
    if (text.length > 4000) return 'Shorten your message to 4,000 characters.'
    return text.trim() ? 'Send via ' + label + ' · ⌘ Enter' : ''
  }
  const note = info()
  const action = 'Send via ' + label
  return (
    <div className="compose">
      {adding && (
        <form
          className="attach-link"
          onSubmit={(e) => {
            e.preventDefault()
            const post = postFromUrl(String(new FormData(e.currentTarget).get('post')))
            if (!post) return notify('Paste a direct Instagram, X or YouTube link.')
            update([text.trimEnd(), post.url].filter(Boolean).join(' '))
            add(false)
          }}
        >
          <input
            type="url"
            aria-label="Post URL"
            name="post"
            placeholder="Paste a post link"
            autoFocus
            required
          />
          <button className="quiet" type="submit" disabled={sending || !proof}>
            Add to draft
          </button>
        </form>
      )}
      <div className="row">
        <Action
          label={adding ? 'Cancel adding link' : 'Add a post link'}
          onClick={() => add(!adding)}
          extra="add-post"
        >
          <Plus />
        </Action>
        <textarea
          rows={1}
          aria-label="Reply draft"
          placeholder={'Message ' + name + '…'}
          value={text}
          readOnly={sending || !proof}
          onChange={(e) => update(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key !== 'Enter' ||
              !(e.metaKey || e.ctrlKey) ||
              e.shiftKey ||
              e.altKey ||
              e.nativeEvent.isComposing ||
              e.repeat ||
              !e.isTrusted
            )
              return
            e.preventDefault()
            void send()
          }}
        />
        {rows.length + unavailable.length > 1 ? (
          <label className="destinations" title={'Reply via ' + label}>
            <Brand source={site} />
            <ChevronDown />
            <select
              aria-label="Reply via"
              value={id}
              onChange={(event) => choose(event.target.value)}
            >
              {rows.map((r) => (
                <option key={identity(r).id} value={identity(r).id} disabled={r.cached}>
                  {destination(r)}
                  {r.cached ? ' · Saved' : ''}
                </option>
              ))}
              {unavailable.map((a) => (
                <option key={a.id} disabled>
                  {labels[a.site]} · Show in source inbox
                </option>
              ))}
            </select>
          </label>
        ) : (
          <Brand source={site} />
        )}
        <button
          type="button"
          className="icon"
          aria-label={action}
          title={check === 'ready' ? action + ' · ⌘ Enter' : note || 'Checking ' + label}
          disabled={!ready}
          onClick={(e) => {
            if (e.isTrusted) void send()
          }}
        >
          <Send />
        </button>
      </div>
      {note && (
        <small className="send-status" role="status">
          {note}
          {(status === 'unconfirmed' || status === 'draft-changed') && (
            <button onClick={() => update(text)}>I checked</button>
          )}
        </small>
      )}
    </div>
  )
}
