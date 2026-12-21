import { useState, type ReactNode } from 'react'
import { FaRedditAlien, FaXTwitter, FaWhatsapp } from 'react-icons/fa6'
import { FiInstagram, FiYoutube } from 'react-icons/fi'
import { Search, X } from 'lucide-react'
import { names, clock, type Entry } from './data'
import { useApp } from './state'
import type { Source } from './balance'

const brands = {
  whatsapp: FaWhatsapp,
  instagram: FiInstagram,
  youtube: FiYoutube,
  reddit: FaRedditAlien,
  x: FaXTwitter,
}
export function Brand({ source }: { source: Source | 'whatsapp' }) {
  const Symbol = brands[source]
  const label = source === 'whatsapp' ? 'WhatsApp' : names[source]
  return (
    <span className="brand" title={label} role="img" aria-label={label}>
      <Symbol aria-hidden="true" />
    </span>
  )
}
export function Avatar({ name }: { name: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join('')
    .toUpperCase()
  return (
    <span className="avatar" aria-hidden>
      {initials}
    </span>
  )
}
export function Photo({ item }: { item: Entry }) {
  const { prefs, live } = useApp()
  const [failed, setFailed] = useState(false)
  if (failed || item.restricted) return null
  if (live && item.image)
    return (
      <span className="photo social-photo">
        <img
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          src={item.image}
          onError={() => setFailed(true)}
        />
      </span>
    )
  if (!prefs.thumbnails || !item.video) return null
  return (
    <span className="photo">
      <img
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        src={'https://i.ytimg.com/vi/' + item.video + '/hqdefault.jpg'}
      />
      {item.duration && <small>{clock(item.duration)}</small>}
    </span>
  )
}
export function Action({
  children,
  label,
  onClick,
  active,
  extra = '',
}: {
  children: ReactNode
  label: string
  onClick: () => void
  active?: boolean
  extra?: string
}) {
  return (
    <button
      type="button"
      className={'icon ' + extra}
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
export function Find({
  value,
  change,
  hint = 'Search',
  focus = false,
}: {
  value: string
  change: (text: string) => void
  hint?: string
  focus?: boolean
}) {
  return (
    <div className="find">
      <Search size={16} />
      <input
        aria-label={hint}
        autoFocus={focus}
        placeholder={hint}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
      {value && (
        <Action label="Clear search" onClick={() => change('')}>
          <X size={15} />
        </Action>
      )}
    </div>
  )
}
