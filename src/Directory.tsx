import { useState } from 'react'
import { ArrowLeft, ArrowUpRight, Import, MessageCircle } from 'lucide-react'
import { profileLink } from './people'
import { MessageText } from './PostViewer'
import { LinkAccounts } from './LinkAccounts'
import { Action, Avatar, Find, Brand, Photo } from './ui'
import { normalized } from './data'
import { useApp } from './state'
import { LiveEmpty } from './LivePanel'
import { Empty, More, Timeline } from './Feed'

export function Directory({ messages, selected }: { messages: boolean; selected: string }) {
  const { live, library, people, open, selectChat, prefs } = useApp()
  const [contact, setContact] = useState('')
  // Keep contact names and conversation paths out of browser history.
  function profileRoute(id: string) {
    return '#' + section + '/' + (id.startsWith('dm/') ? 'contact' : encodeURIComponent(id))
  }
  const chosen = selected === 'contact' ? contact : selected
  const [linksOnly, setLinksOnly] = useState(false)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(50)
  const [filter, setFilter] = useState('')
  const [history, setHistory] = useState(80)
  const section = messages ? (live?.personal ? 'messages/archive' : 'messages') : 'people'
  const chats = library.chats
  const directory = messages
    ? chats.map((c, index) => ({
        name: c.name,
        person: undefined,
        id: String(index),
        info: c.messages.length.toLocaleString() + ' messages',
      }))
    : people
        .filter(
          (c) =>
            normalized(c.name).includes(normalized(query)) ||
            c.accounts.some((a) => normalized(a.name).includes(normalized(query))),
        )
        .map((c) => ({
          name: c.name,
          id: c.id,
          person: c,
          info: live
            ? c.items.length + (c.items.length === 1 ? ' post' : ' posts')
            : c.items.length + ' saved',
        }))
  const rows = directory.filter((c) => !messages || normalized(c.name).includes(normalized(query)))
  const current =
    rows.find((c) => c.id === chosen || c.person?.accounts.some((a) => a.id === chosen)) || rows[0]
  const person = messages ? undefined : people.find((c) => c.id === current?.id)
  const chatAccounts = person?.accounts.filter((a) => a.dm) ?? []
  const photos =
    person?.items
      .filter((i) => i.image || (i.video && prefs.thumbnails && !i.restricted))
      .slice(0, 4) ?? []
  const chat = messages ? chats[Number(current?.id)] : undefined
  if (live && !messages && !people.length) return <LiveEmpty />
  if (messages ? !directory.length : !people.length)
    return messages ? (
      <div className="welcome">
        <a className="primary" href="https://web.whatsapp.com/" target="_blank" rel="noreferrer">
          Open WhatsApp <ArrowUpRight />
        </a>
        <p>Import a WhatsApp text export without media. It stays in this browser, read-only.</p>
        <button className="primary" onClick={() => open('chat')}>
          <Import />
          Import conversation
        </button>
      </div>
    ) : (
      <Empty>Import your channel list.</Empty>
    )

  const lines =
    chat?.messages.filter(
      (m) => !filter || normalized(m.author + ' ' + m.text).includes(normalized(filter)),
    ) || []
  const key = filter || current?.id
  return (
    <div className={'directory ' + (selected ? 'detail' : '')}>
      <aside>
        <div className="row">
          <Find
            hint={messages ? 'Search chats' : 'Find someone'}
            value={query}
            change={(value) => {
              setQuery(value)
              setFilter('')
              setLimit(50)
            }}
          />
          {messages && live?.personal && (
            <a className="quiet" href="#messages">
              Live
            </a>
          )}
          <Action
            label={messages ? 'Import conversation' : 'Import library'}
            onClick={() => open(messages ? 'chat' : 'import')}
          >
            <Import />
          </Action>
        </div>
        {rows.slice(0, limit).map((row) => (
          <a
            key={row.id}
            className="contact"
            href={profileRoute(row.id)}
            aria-current={current?.id === row.id ? 'true' : undefined}
            onClick={() => {
              setContact(row.id)
              setFilter('')
              setHistory(80)
              setLinksOnly(false)
            }}
          >
            <Avatar name={row.name} src={row.person?.avatar} />
            <span className="copy">
              <span className="name">{row.name}</span>
              <small className="row">
                {'person' in row
                  ? [...new Set(row.person?.accounts.map((a) => a.site))].map((site) => (
                      <Brand key={site} source={site} />
                    ))
                  : null}
                {row.info}
              </small>
            </span>
          </a>
        ))}
        {rows.length > limit && <More onClick={() => setLimit(limit + 50)} />}
        {!rows.length && <p className="empty">No matches.</p>}
      </aside>
      <section className="person" key={current?.id}>
        <a href={'#' + section} className="back">
          <ArrowLeft size={17} />
          Back
        </a>
        {current && (
          <div className="row profile">
            <Avatar name={current.name} src={person?.avatar} />
            <div className="copy grow">
              <h1>{current.name}</h1>
              <div className="row badges">
                {person?.accounts
                  .filter((a) => !a.dm)
                  .map((a) =>
                    profileLink(a) ? (
                      <a
                        key={a.id}
                        href={profileLink(a)}
                        title={a.name}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Brand source={a.site} />
                      </a>
                    ) : (
                      <Brand key={a.id} source={a.site} />
                    ),
                  )}
              </div>
            </div>
            {chatAccounts.length > 0 && (
              <button
                className="primary"
                onClick={() => {
                  selectChat(chatAccounts[0].id)
                  location.hash = 'messages'
                }}
              >
                <MessageCircle />
                Message
              </button>
            )}
            {person && (
              <LinkAccounts
                person={person}
                onChange={(id) => {
                  setQuery('')
                  setContact(id)
                  location.hash = profileRoute(id)
                }}
              />
            )}
          </div>
        )}
        {person && (
          <>
            {!!photos.length && (
              <div className="gallery">
                {photos.map((item) => (
                  <button aria-label="View details" key={item.url} onClick={() => open(item)}>
                    <Photo item={item} />
                  </button>
                ))}
              </div>
            )}
            <div className="row tabs">
              <button aria-pressed={!linksOnly} onClick={() => setLinksOnly(false)}>
                Activity
              </button>
              <button aria-pressed={linksOnly} onClick={() => setLinksOnly(true)}>
                Accounts
              </button>
            </div>
            {linksOnly ? (
              person.accounts.map((a) => (
                <div className="row account-link" key={a.id}>
                  <Brand source={a.site} />
                  {a.name}
                  <span className="grow" />
                  {profileLink(a) && (
                    <a
                      href={profileLink(a)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Open profile"
                    >
                      <ArrowUpRight />
                    </a>
                  )}
                </div>
              ))
            ) : person.items.length ? (
              <Timeline items={person.items} compact />
            ) : (
              <small>No posts from this contact yet.</small>
            )}
          </>
        )}
        {chat && (
          <>
            <Find hint="Search conversation" value={filter} change={setFilter} />
            {lines.length > history && (
              <button className="more" onClick={() => setHistory(history + 80)}>
                Earlier messages
              </button>
            )}
            {!lines.length && <p className="empty">No matches.</p>}
            {lines.slice(-history).map((line, index) => (
              <div className="message" key={key + String(index)}>
                <small>
                  {line.author} · {line.date}
                </small>
                <MessageText text={line.text} />
              </div>
            ))}
          </>
        )}
      </section>
    </div>
  )
}
