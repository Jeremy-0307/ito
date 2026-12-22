import { useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronDown,
  Send,
  Heart,
  MessageCircle,
  Play,
  Ellipsis,
  Funnel,
  Import,
  Plus,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
} from 'lucide-react'
import {
  adjustWeights,
  defaultWeights,
  mixPosts,
  sources,
  type Source,
  type Weights,
} from './balance'
import { names, normalized, clock, type Entry } from './data'
import { embedFor } from './embeds'
import { useApp, toggle } from './state'
import { bookmarked } from './combined'
import { LiveEmpty, ConnectionStatus, Shortcuts } from './LivePanel'
import { Action, Avatar, Brand, Find, Photo } from './ui'

export function Balance() {
  const { prefs, library, update, open } = useApp()
  const start = useRef<Weights | null>(null)
  const present = sources.filter((s) => library.entries.some((e) => e.source === s))
  const visible = present.filter((s) => prefs.enabled.includes(s))
  const total = visible.reduce((sum, s) => sum + prefs.weights[s], 0)
  function change(source: Source, value: number) {
    const weights = start.current ?? prefs.weights
    const active = sources.filter((s) => visible.includes(s))
    if (active.length === sources.length)
      return update({ weights: adjustWeights(weights, source, value) })
    // Preserve inactive preferences and adjust just the active portion of the mix.
    const available = active.reduce((sum, s) => sum + weights[s], 0)
    const other = active.filter((s) => s !== source)
    const left = available - weights[source]
    const next = { ...weights, [source]: (available * value) / 100 }
    for (const key of other)
      next[key] = (available - next[source]) * (left ? weights[key] / left : 1 / other.length)
    update({ weights: next })
  }
  return (
    <section className="balance">
      <div className="row">
        <h2>Balance</h2>
        <span className="grow" />
        {(total === 0 || sources.some((s) => prefs.weights[s] !== defaultWeights[s])) && (
          <Action label="Reset balance" onClick={() => update({ weights: defaultWeights })}>
            <RotateCcw size={15} />
          </Action>
        )}
        <Action label="Filter sources" onClick={() => open('filter')}>
          <Funnel size={16} />
        </Action>
      </div>
      {visible.length === 1 ? (
        <div className="row single-source">
          <Brand source={visible[0]} />
          <span className="grow" />
          <span>100%</span>
        </div>
      ) : (
        visible.map((source) => {
          const value = total ? Math.round((1000 * prefs.weights[source]) / total) / 10 : 0
          return (
            <label className="slider" key={source}>
              <Brand source={source} />
              <input
                type="range"
                aria-label={names[source] + ' share'}
                aria-valuetext={value + '%'}
                min={0}
                max={100}
                step={0.1}
                value={value}
                disabled={visible.length < 2 || total === 0}
                style={{
                  backgroundImage:
                    'linear-gradient(90deg,#65c8ff,#9298ff ' +
                    value +
                    '%,var(--line) ' +
                    value +
                    '%)',
                }}
                onPointerDown={(e) => {
                  start.current = prefs.weights
                  e.currentTarget.setPointerCapture(e.pointerId)
                }}
                onLostPointerCapture={() => {
                  start.current = null
                }}
                onChange={(e) => change(source, e.target.valueAsNumber)}
              />
              <span>{value}%</span>
            </label>
          )
        })
      )}
    </section>
  )
}

export function SourceFilter() {
  const { library, prefs, update } = useApp()
  const available = sources.filter((s) => library.entries.some((e) => e.source === s))
  return (
    <>
      <h2>Sources</h2>
      {available.map((source) => {
        const selected = prefs.enabled.includes(source)
        return (
          <button
            key={source}
            aria-pressed={selected}
            className="pick"
            onClick={() => {
              const enabled = toggle(prefs.enabled, source)
              const next = available.filter((s) => enabled.includes(s))
              if (!next.length) return
              update({
                enabled,
                ...(next.every((s) => prefs.weights[s] === 0) ? { weights: defaultWeights } : {}),
              })
            }}
          >
            <Brand source={source} />
            {names[source]}
            <span className="grow" />
            {selected && <Check />}
          </button>
        )
      })}
      <button
        className="quiet"
        onClick={() => update({ enabled: [...sources], weights: defaultWeights })}
      >
        Reset sources and balance
      </button>
    </>
  )
}

export function Empty({ children }: { children: string }) {
  const { open } = useApp()
  return (
    <div className="welcome">
      <h1>{children}</h1>
      <div className="row">
        <button className="primary" onClick={() => open('import')}>
          <Import />
          Import library
        </button>
        <button className="secondary" onClick={() => open('link')}>
          <Plus />
          Add link
        </button>
      </div>
      <p>Your library stays in this browser.</p>
    </div>
  )
}

export function postTitle(item: Entry) {
  if (
    /^youtube video #/i.test(item.title) ||
    item.title === item.url ||
    !item.title.trim() ||
    /^https?:\/\/(?:www\.)?(?:instagram\.com|x\.com|youtube\.com)\/\S+$/.test(item.title)
  ) {
    if (item.reel || item.url.includes('/reel/')) return 'Watch reel'
    if (item.video) return 'Watch video'
    return item.image ? 'View photo' : 'View post'
  }
  return item.title
}

export function EntryActions({ item }: { item: Entry }) {
  const { prefs, update, notify, live, stored } = useApp()
  const saved = prefs.saved.includes(item.url)
  return (
    <>
      <Action
        label="Copy link"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(item.url)
            notify('Link copied')
          } catch {
            notify('Clipboard unavailable. Open the original to copy its address.')
          }
        }}
      >
        <Send />
      </Action>
      <span className="grow" />
      <Action
        label={saved ? 'Remove bookmark' : 'Bookmark'}
        active={saved}
        onClick={() => {
          const savedUrls = toggle(prefs.saved, item.url)
          if (live || !stored.entries.some((entry) => entry.url === item.url)) {
            // Keep bookmarks only by explicit request. Drop temporary image URLs.
            const kept = (prefs.kept || []).filter((e) => e.url !== item.url)
            if (!saved && !stored.entries.some((entry) => entry.url === item.url))
              kept.unshift({ ...item, image: undefined, avatar: undefined, stamp: undefined })
            update({ saved: savedUrls, kept })
          } else update({ saved: savedUrls })
          notify(saved ? 'Bookmark removed' : 'Bookmarked')
        }}
      >
        <Bookmark fill={saved ? 'currentColor' : 'none'} />
      </Action>
    </>
  )
}

export function Original({ item }: { item: Entry }) {
  const { prefs, update } = useApp()
  return (
    <a
      className="original"
      href={item.url}
      target="_blank"
      rel="noreferrer"
      onClick={() =>
        update({ viewed: [item.url, ...prefs.viewed.filter((url) => url !== item.url)] })
      }
    >
      Open on {names[item.source]} <ArrowUpRight size={15} />
    </a>
  )
}

export function Snippet({ item }: { item: Entry }) {
  const { open, channels } = useApp()
  return (
    <button className="snippet" onClick={() => open(item)}>
      <Photo item={item} />
      <span className="copy">
        <span>{postTitle(item)}</span>
        <small>{channels.get(item.channel || '') || names[item.source]}</small>
      </span>
    </button>
  )
}

function Article({ item }: { item: Entry }) {
  const { channels, prefs, open, update } = useApp()
  const author = item.author || channels.get(item.channel || '')
  const name = author || names[item.source]
  const stamp = item.stamp || item.date
  const details = [item.duration && clock(item.duration), item.restricted && 'Availability limited']
    .filter(Boolean)
    .join(' · ')
  const caption = (
    <>
      <Avatar name={name} src={item.avatar} />
      <span className="copy">
        <span className="name">
          {name}
          {stamp && <small> · {stamp}</small>}
        </span>
        {details && <small>{details}</small>}
      </span>
    </>
  )
  const title = postTitle(item)
  const embed = embedFor(item)
  function openStory() {
    if (embed && !prefs.viewed.includes(item.url)) update({ viewed: [item.url, ...prefs.viewed] })
    open(item)
  }
  const media = !item.restricted && (item.image || (item.video && prefs.thumbnails))
  const fallback = title !== item.title
  return (
    <article className={media ? 'with-media' : 'text-post'}>
      <header className="row">
        {item.channel && channels.has(item.channel) ? (
          <a className="by" href={'#people/' + encodeURIComponent(item.channel)}>
            {caption}
          </a>
        ) : (
          <span className="by">{caption}</span>
        )}
        <span className="grow" />
        <Brand source={item.source} />
        <Action label="View details" onClick={() => open(item)}>
          <Ellipsis />
        </Action>
      </header>
      <button
        className="story"
        aria-label={embed ? 'Open ' + embed.title + ' in Ito' : fallback ? title : undefined}
        onClick={openStory}
      >
        <span className={fallback && media ? 'media-fallback' : undefined}>{title}</span>
        <Photo item={item} large />
      </button>
      <footer className="row">
        {item.likes && (
          <span className="row metric" title="Likes">
            <Heart />
            {item.likes}
          </span>
        )}
        {embed ? (
          <button
            className="row metric"
            aria-label={'View ' + embed.title}
            title="Open in Ito"
            onClick={openStory}
          >
            {item.video || item.reel ? <Play /> : <MessageCircle />}
            {item.replies}
          </button>
        ) : (
          <a
            className="row metric"
            onClick={() =>
              update({ viewed: [item.url, ...prefs.viewed.filter((url) => url !== item.url)] })
            }
            href={item.url}
            target="_blank"
            rel="noreferrer"
            title={'Open on ' + names[item.source]}
            aria-label={'Open on ' + names[item.source]}
          >
            {item.video || item.reel ? <Play /> : <MessageCircle />}
            {item.replies}
          </a>
        )}
        {prefs.viewed.includes(item.url) && <Check className="seen" />}
        <EntryActions item={item} />
      </footer>
    </article>
  )
}
export function More({ onClick }: { onClick: () => void }) {
  return (
    <button className="more" onClick={onClick}>
      Show more <ChevronDown size={15} />
    </button>
  )
}

export function Timeline({ items, compact = false }: { items: Entry[]; compact?: boolean }) {
  const [count, setCount] = useState(20)
  return (
    <>
      {items
        .slice(0, count)
        .map((item) =>
          compact ? <Snippet item={item} key={item.url} /> : <Article item={item} key={item.url} />,
        )}
      {count < items.length && <More onClick={() => setCount(count + 20)} />}
    </>
  )
}

function Picks({ recent }: { recent: Entry[] }) {
  const { library } = useApp()
  const [offset, move] = useState(0)
  const pool = library.entries.filter((i) => !i.restricted && postTitle(i) === i.title)
  if (!recent.length && !pool.length) return null
  if (recent.length)
    return (
      <>
        <h2>Recently saved</h2>
        {recent.slice(0, 3).map((item) => (
          <Snippet key={item.url} item={item} />
        ))}
      </>
    )
  const step = Math.max(1, Math.floor(pool.length / 4))
  const picks = Array.from(
    { length: Math.min(pool.length, 3) },
    (_, i) => pool[(offset + (i + 1) * step) % pool.length],
  )
  return (
    <>
      <div className="row">
        <h2>From your library</h2>
        <span className="grow" />
        {pool.length > 3 && (
          <Action
            label="Shuffle suggestions"
            onClick={() => move((n) => n + 1 + Math.floor(Math.random() * (pool.length - 1)))}
          >
            <Shuffle />
          </Action>
        )}
      </div>
      {picks.map((item) => (
        <Snippet key={item.url} item={item} />
      ))}
    </>
  )
}

export function Feed({ page }: { page: string }) {
  const { prefs, library, stored, channels, open, update, live } = useApp()
  const [q, change] = useState('')
  const [unopened, showUnopened] = useState(false)
  const recent = useMemo(() => {
    return bookmarked(prefs.saved, prefs.kept, library)
  }, [prefs.saved, library, prefs.kept])
  const home = page === 'feed'
  const list = useMemo(() => {
    if (home) return mixPosts(library.entries, prefs.weights, prefs.enabled)
    const query = normalized(q)
    const viewed = new Set(prefs.viewed)
    return (page === 'saved' ? recent : library.entries).filter(
      (e) =>
        (!unopened || !viewed.has(e.url)) &&
        (!query ||
          normalized(
            [
              e.title,
              e.author,
              e.channel && channels.get(e.channel),
              names[e.source],
              e.description,
              e.url,
              ...(e.tags || []),
            ].join(' '),
          ).includes(query)),
    )
  }, [
    home,
    page,
    library.entries,
    prefs.weights,
    prefs.enabled,
    q,
    unopened,
    prefs.viewed,
    channels,
    recent,
  ])
  if (live && !library.entries.length && page !== 'saved') return <LiveEmpty />
  if (!live && !library.entries.length) return <Empty>Bring your links together.</Empty>
  return (
    <div className="feed-layout">
      <section className="timeline">
        {home ? (
          <div className="mobile-tools row">
            <Action label="Balance" onClick={() => open('balance')}>
              <SlidersHorizontal />
            </Action>
          </div>
        ) : (
          <div className="lookup">
            <Find
              value={q}
              change={change}
              focus
              hint={page === 'saved' ? 'Search bookmarks' : 'Search titles, channels and tags'}
            />
            <div className="row">
              <small>
                {list.length.toLocaleString()} {list.length === 1 ? 'result' : 'results'}
              </small>
              <span className="grow" />
              <button
                className="quiet"
                aria-pressed={unopened}
                onClick={() => showUnopened(!unopened)}
              >
                {unopened && <Check />}Unopened
              </button>
            </div>
          </div>
        )}
        {list.length > 0 ? (
          <Timeline key={q} items={list} />
        ) : (
          <div className="empty">
            {home ? (
              <button
                className="secondary"
                onClick={() => update({ enabled: [...sources], weights: defaultWeights })}
              >
                Reset filters
              </button>
            ) : page === 'saved' && !recent.length ? (
              'Bookmark a post to keep it here.'
            ) : (
              'No matching links.'
            )}
          </div>
        )}
      </section>
      <aside className="inspector">
        {home && <Balance />}
        <section>
          {page !== 'saved' && <Picks recent={recent} />}
          {live ? (
            <ConnectionStatus />
          ) : (
            <>
              <div className="summary">
                {stored.entries.length.toLocaleString()} links ·{' '}
                {stored.channels.length.toLocaleString()} channels
              </div>
              <button className="quiet" onClick={() => open('import')}>
                <Import />
                Import library
              </button>
              <Shortcuts />
            </>
          )}
        </section>
      </aside>
    </div>
  )
}
