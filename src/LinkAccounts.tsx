import { useState } from 'react'
import { Link2, Unlink } from 'lucide-react'
import { useApp } from './state'
import { groupAccounts, separate, type Person, type Identity } from './people'
import { normalized } from './data'
import { Brand, Find, Action } from './ui'

export function LinkAccounts({
  person,
  onChange,
}: {
  person: Person
  onChange?: (id: string) => void
}) {
  const { people, prefs, update, notify } = useApp()
  const [editing, setEditing] = useState(false)
  const [query, setQuery] = useState('')
  const choices = editing
    ? people.filter(
        (p) =>
          p.id !== person.id &&
          p.accounts.some((a) => normalized(a.name + ' ' + a.site).includes(normalized(query))),
      )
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
      <button className="quiet" aria-expanded={editing} onClick={() => setEditing(!editing)}>
        <Link2 />
        {editing ? 'Done' : 'Link accounts'}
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
            Choose another profile or chat for this person. Linked names stay in this browser.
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
