import { useState } from 'react'
import { Info, Link2, Unlink } from 'lucide-react'
import { useApp } from './state'
import { groupAccounts, linkPerson, separate, type Person, type Identity } from './people'
import { normalized } from './data'
import { Brand, Find, Action } from './ui'

export function LinkAccounts({
  person,
  onChange,
  compact,
}: {
  person: Person
  onChange?: (id: string) => void
  compact?: boolean
}) {
  const { people, prefs, update, notify } = useApp()
  const [editing, setEditing] = useState(false)
  const [query, setQuery] = useState('')
  const canJoin = (p: Person) =>
    !p.accounts.some(
      (candidate) =>
        candidate.dm &&
        person.accounts.some((current) => current.dm && current.site === candidate.site),
    )
  const choices = editing
    ? people
        .filter(
          (p) =>
            p.id !== person.id &&
            canJoin(p) &&
            p.accounts.some((a) => normalized(a.name + ' ' + a.site).includes(normalized(query))),
        )
        .sort((a, b) => Number(b.dm ?? false) - Number(a.dm ?? false))
    : []
  function associate(other: Identity) {
    update({ groups: groupAccounts(prefs.groups, person.accounts[0], other) })
    notify('Accounts linked in this browser')
    setQuery('')
    setEditing(false)
    onChange?.(person.id)
  }
  return (
    <>
      <button
        className={compact ? 'icon' : 'quiet'}
        aria-expanded={editing}
        onClick={() => setEditing(!editing)}
        aria-label={editing ? 'Done' : 'Link accounts'}
        title={editing ? 'Done' : 'Link accounts'}
      >
        {compact ? (
          <Info />
        ) : (
          <>
            <Link2 />
            {editing ? 'Done' : 'Link accounts'}
          </>
        )}
      </button>
      {editing && (
        <section className="account-picker">
          {person.accounts.map((a) => (
            <div key={a.id} className="row">
              <Brand source={a.site} />
              {a.name}
              {a.dm && <small>Chat</small>}
              <span className="grow" />
              {person.accounts.length > 1 && (
                <Action
                  label={'Unlink ' + a.name}
                  onClick={() => {
                    update({ groups: separate(prefs.groups, a.id) })
                    notify('Account unlinked')
                    onChange?.(person.accounts.find((other) => other.id !== a.id)!.id)
                  }}
                >
                  <Unlink />
                </Action>
              )}
            </div>
          ))}
          <small>
            Link one chat per service to merge messages here. Opening the timeline can mark all
            linked chats read. Linked names stay in this browser.
          </small>
          <Find hint="Search accounts and chats" focus value={query} change={setQuery} />
          <div className="choices">
            {choices.slice(0, 30).map((p) => (
              <button className="row" key={p.id} onClick={() => associate(p.accounts[0])}>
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
              <small>No matching accounts. Open the inbox to include its contacts.</small>
            )}
          </div>
        </section>
      )}
    </>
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
