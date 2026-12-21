import { useState } from 'react'
import { ArrowLeft, ArrowUpRight, Import } from 'lucide-react'
import { Action, Avatar, Find } from './ui'
import { normalized } from './data'
import { useApp } from './state'
import { LiveEmpty } from './LivePanel'
import { Empty, More, Timeline } from './Feed'

export function Directory({ messages, selected }: { messages: boolean; selected: string }) {
  const { live, library, people, open } = useApp()
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(50)
  const [filter, setFilter] = useState('')
  const [history, setHistory] = useState(80)
  const section = messages ? (live?.personal ? 'messages/archive' : 'messages') : 'people'
  const chats = library.chats
  const directory = messages
    ? chats.map((c, index) => ({
        name: c.name,
        id: String(index),
        info: c.messages.length.toLocaleString() + ' messages',
      }))
    : people.map((c) => ({
        name: c.name,
        id: c.id,
        info: live
          ? c.items.length + (c.items.length === 1 ? ' post' : ' posts')
          : c.items.length + ' saved',
      }))
  const rows = directory.filter((c) => normalized(c.name).includes(normalized(query)))
  const current = rows.find((c) => c.id === selected) || rows[0]
  const person = messages ? undefined : people.find((c) => c.id === current?.id)
  const chat = messages ? chats[Number(current?.id)] : undefined
  if (live && !messages && !directory.length) return <LiveEmpty />
  if (!directory.length)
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
            href={'#' + section + '/' + encodeURIComponent(row.id)}
            aria-current={current?.id === row.id ? 'true' : undefined}
            onClick={() => {
              setFilter('')
              setHistory(80)
            }}
          >
            <Avatar name={row.name} />
            <span className="copy">
              <span className="name">{row.name}</span>
              <small>{row.info}</small>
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
            <Avatar name={current.name} />
            <h1>{current.name}</h1>
            {person && /^UC[\w-]{22}$/.test(person.id) && (
              <a
                className="quiet"
                href={'https://www.youtube.com/channel/' + person.id}
                target="_blank"
                rel="noreferrer"
                aria-label="Open channel"
              >
                <ArrowUpRight />
              </a>
            )}
          </div>
        )}
        {person && (
          <>
            {!live && <h2>Saved videos</h2>}
            <Timeline items={person.items} compact />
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
                <p>{line.text}</p>
              </div>
            ))}
          </>
        )}
      </section>
    </div>
  )
}
