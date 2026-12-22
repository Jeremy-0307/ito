import { useState } from 'react'
import { Info, Link2, Pencil, Plus, Unlink } from 'lucide-react'
import { useApp, type ProfileSheet } from './state'
import {
  accountType,
  accountTypes,
  editGroup,
  groupAccounts,
  linkPerson,
  separate,
  type AccountType,
  type Group,
  type Identity,
  type Person,
} from './people'
import { normalized } from './data'
import { Brand, Find, Action } from './ui'
import { labels } from './LivePanel'
import type { Platform } from './live'

export function LinkAccounts({
  person,
  onChange,
  compact,
}: {
  person: Person
  onChange?: (id: string) => void
  compact?: boolean
}) {
  const { open } = useApp()
  const label = person.accounts.length > 1 ? 'Edit linked accounts' : 'Link accounts'
  return (
    <button
      className={compact ? 'icon' : 'quiet'}
      aria-haspopup="dialog"
      onClick={() => open({ accounts: person.accounts, onChange })}
      aria-label={label}
      title={label}
    >
      {compact ? (
        <Info />
      ) : (
        <>
          <Link2 />
          {label}
        </>
      )}
    </button>
  )
}

export function AccountPicker({ accounts, onChange }: ProfileSheet) {
  const { people, prefs, update, notify, live, open, chatId, selectChat } = useApp()
  const [query, setQuery] = useState('')
  const [error, fail] = useState('')
  const [mode, setMode] = useState<'list' | 'account' | 'settings'>('list')
  const [replace, setReplace] = useState<Identity>()
  const available = (Object.keys(accountTypes) as AccountType[]).filter(
    (type) => !accounts.some((a) => accountType(a) === type),
  )
  const [type, choose] = useState<AccountType>(available[0])
  const [value, enter] = useState('')
  const first = accounts[0]
  const name = first.alias || first.name
  const chats = accounts.filter((a) => a.dm)
  const visible = live?.contacts ?? []
  const matches = visible.filter((a) => a.site === type)
  const choices = people
    .filter(
      (p) =>
        !p.accounts.some((candidate) =>
          accounts.some(
            (current) =>
              current.id === candidate.id ||
              (accountType(candidate) && accountType(candidate) === accountType(current)),
          ),
        ) &&
        p.accounts.some((a) =>
          normalized([p.name, a.name, a.site].join(' ')).includes(normalized(query)),
        ),
    )
    .sort((a, b) => Number(!!b.dm) - Number(!!a.dm))

  function edit(a?: Identity) {
    fail('')
    setReplace(a)
    choose(a ? accountType(a)! : available[0])
    enter(a?.site === 'x' && a.dm ? a.id : a?.name || '')
    setMode('account')
  }
  function save(groups: Group[], next: Group, message: string) {
    update({ groups })
    // Stay on the edited person even when the original chat was replaced.
    if (chatId && !next.some((a) => a.id === chatId)) {
      selectChat(
        next.find((a) => a.dm && visible.some((c) => c.id === a.id))?.id ??
          next.find((a) => a.dm)?.id ??
          '',
      )
    }
    onChange?.(next[0].id)
    open(null)
    notify(message)
  }
  function apply(change: Parameters<typeof editGroup>[2]) {
    try {
      const groups = editGroup(prefs.groups, accounts, change, visible)
      save(groups, groups[0], 'Profile saved in this browser')
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Could not save this profile.')
    }
  }
  const stale = prefs.groups.find((g) => g.some((a) => a.id === first.id))
  if (JSON.stringify(stale ?? [first]) !== JSON.stringify(accounts))
    return <p role="alert">This profile changed in another tab. Reopen it to review the links.</p>
  return (
    <section className="account-picker">
      <h2>{name}</h2>
      {mode === 'list' ? (
        <>
          <div className="row">
            <small className="grow">Linked accounts</small>
            {accounts.length > 1 && (
              <button className="quiet" onClick={() => setMode('settings')}>
                <Pencil />
                Edit profile
              </button>
            )}
          </div>
          <div>
            {accounts.map((a) => {
              const kind = accountType(a)
              return (
                <div key={a.id} className="row linked-account">
                  <Brand source={a.site} />
                  <span className="copy grow">
                    <span>{a.name}</span>
                    <small>
                      {kind ? accountTypes[kind] : 'YouTube'}
                      {a.dm && live?.inbox && !visible.some((c) => c.id === a.id)
                        ? ' · Outside visible inbox'
                        : ''}
                    </small>
                  </span>
                  {kind && accounts.length > 1 && (
                    <Action label={'Edit ' + accountTypes[kind]} onClick={() => edit(a)}>
                      <Pencil />
                    </Action>
                  )}
                  {accounts.length > 1 && (
                    <Action
                      label={'Unlink ' + a.name}
                      onClick={() => {
                        save(
                          separate(prefs.groups, a.id),
                          accounts.filter((c) => c.id !== a.id),
                          'Account unlinked',
                        )
                      }}
                    >
                      <Unlink />
                    </Action>
                  )}
                </div>
              )
            })}
          </div>
          {!!available.length && (
            <button className="secondary" onClick={() => edit()}>
              <Plus />
              Add account
            </button>
          )}
          <small>
            Link a chat to merge messages. A username adds posts. Opening a merged chat can mark
            messages read.
          </small>
          <Find hint="Search accounts and chats" value={query} change={setQuery} />
          <div className="choices">
            {choices.slice(0, 30).map((p) => (
              <button
                className="row"
                key={p.id}
                onClick={() => {
                  const groups = groupAccounts(prefs.groups, first, p.accounts[0])
                  save(groups, groups[0], 'Accounts linked in this browser')
                }}
              >
                {p.accounts.map((a) => (
                  <Brand source={a.site} key={a.id} />
                ))}
                {p.name}
                {p.dm && <small>Chat</small>}
                <span className="grow" />
                <Link2 />
              </button>
            ))}
            {!choices.length && (
              <small>No matching accounts. Use Add account or edit an existing link.</small>
            )}
          </div>
        </>
      ) : (
        <form
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault()
            if (mode === 'account') return apply({ type, value, replace: replace?.id })
            const data = new FormData(event.currentTarget)
            apply({
              alias: String(data.get('alias') || ''),
              replyVia: (data.get('replyVia') || undefined) as Platform | undefined,
            })
          }}
        >
          {mode === 'settings' ? (
            <>
              <label>
                Display name
                <input name="alias" defaultValue={name} maxLength={80} autoFocus />
              </label>
              {!!chats.length && (
                <label>
                  Default reply service
                  <select name="replyVia" defaultValue={first.replyVia || ''}>
                    <option value="">Most recent chat</option>
                    {chats.map((a) => (
                      <option value={a.site} key={a.id}>
                        {labels[a.site]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <small>These preferences apply only in Ito on this browser.</small>
            </>
          ) : (
            <>
              {!replace && (
                <label>
                  Account type
                  <select
                    value={type}
                    onChange={(event) => {
                      choose(event.target.value as AccountType)
                      enter('')
                      fail('')
                    }}
                  >
                    {available.map((key) => (
                      <option key={key} value={key}>
                        {accountTypes[key]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                {accountTypes[type]}
                {type === 'x' ? (
                  <select value={value} onChange={(e) => enter(e.target.value)} required>
                    <option value="">Choose a conversation</option>
                    {matches.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    autoFocus
                    value={value}
                    onChange={(e) => enter(e.target.value)}
                    list="chat-options"
                    maxLength={512}
                    required
                    spellCheck={false}
                  />
                )}
              </label>
              {type !== 'x' && !!matches.length && (
                <datalist id="chat-options">
                  {matches.map((a, i) => (
                    <option key={i} value={a.name} />
                  ))}
                </datalist>
              )}
              <small>
                {type.endsWith('Handle')
                  ? 'Enter a username or paste a profile URL. This connects posts only.'
                  : type === 'x'
                    ? 'Choose a visible X chat. Open the inbox first if it is missing.'
                    : value.trim() && !matches.some((a) => a.name === value.trim())
                      ? 'This title is outside the visible inbox. Messages will appear when the exact chat is visible.'
                      : 'Use the exact chat name shown in the source inbox.'}
              </small>
            </>
          )}
          {error && <small role="alert">{error}</small>}
          <div className="row">
            <button
              type="button"
              className="quiet"
              onClick={() => {
                fail('')
                setMode('list')
              }}
            >
              Cancel
            </button>
            <span className="grow" />
            <button className="primary" type="submit">
              Save changes
            </button>
          </div>
        </form>
      )}
    </section>
  )
}

export function LinkByName() {
  const { live, prefs, update, notify } = useApp()
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const labels = {
    whatsapp: 'WhatsApp chat name',
    instagram: 'Instagram chat name',
    instagramHandle: 'Instagram username',
    xHandle: 'X username',
  } as const
  return (
    <details className="manual-link">
      <summary>Link accounts by name</summary>
      <form
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault()
          setError('')
          setSaved('')
          try {
            const fields = Object.fromEntries(new FormData(event.currentTarget))
            const groups = linkPerson(prefs.groups, fields, live?.contacts)
            update({ groups })
            setSaved(groups[0].map((a) => a.name).join(' · '))
            event.currentTarget.reset()
            notify('Accounts linked in this browser')
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not link accounts.')
          }
        }}
      >
        <small>
          Use the exact chat names shown in each inbox. Add usernames to include posts. Messages
          appear when the source chat is visible. Link X chats from the conversation picker.
        </small>
        {Object.entries(labels).map(([key, label]) => {
          const options = live?.contacts.filter((c) => c.site === key) ?? []
          return (
            <label key={key}>
              {label}
              <input
                name={key}
                type="text"
                autoComplete="off"
                spellCheck={false}
                maxLength={key.endsWith('Handle') ? 31 : 512}
                list={'names-' + key}
              />
              {!!options.length && (
                <datalist id={'names-' + key}>
                  {options.map((c, i) => (
                    <option key={i} value={c.name} />
                  ))}
                </datalist>
              )}
            </label>
          )
        })}
        {error && <small role="alert">{error}</small>}
        {saved && <small role="status">{saved}</small>}
        <button className="primary" type="submit">
          Link this person
        </button>
      </form>
    </details>
  )
}
