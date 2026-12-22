import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { Action } from './ui'
import type { ChatSite, Line } from './direct'

function allowed(src: string, site: ChatSite) {
  if (src.startsWith('data:'))
    return src.length <= 350_000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(src)
  if (src.length > 8192 || !URL.canParse(src)) return false
  const url = new URL(src)
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false
  if (site === 'whatsapp') return url.hostname.endsWith('.cdn.whatsapp.net')
  if (site === 'instagram') return /\.(?:cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)
  return url.hostname === 'pbs.twimg.com'
}

function ImageView({ src, loaded }: { src: string; loaded?: () => void }) {
  const [failed, fail] = useState('')
  if (failed === src) return <span className="missing-photo">Image unavailable</span>
  return (
    <img
      className="shared-image"
      src={src}
      alt="Chat photo"
      referrerPolicy="no-referrer"
      loading={loaded && !src.startsWith('data:') ? 'lazy' : 'eager'}
      decoding="async"
      onLoad={loaded}
      onError={() => fail(src)}
    />
  )
}

export function ChatPhotos({
  line,
  site,
  loaded,
}: {
  line: Line
  site: ChatSite
  loaded: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [viewer, view] = useState<{ photos: string[]; index: number }>()
  const photos = (line.images ?? (line.image ? [line.image] : []))
    .slice(0, 4)
    .filter((url) => allowed(url, site))
  const open = !!viewer
  useEffect(() => {
    if (!open) return
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [open])
  function move(by: number) {
    if (viewer)
      view({ ...viewer, index: (viewer.index + by + viewer.photos.length) % viewer.photos.length })
  }
  return (
    <>
      <div className={'chat-photos' + (photos.length > 1 ? ' album' : '')}>
        {photos.map((src, index) => (
          <button
            key={index}
            aria-label={'View photo ' + (index + 1) + ' of ' + photos.length}
            onClick={() => view({ photos, index })}
          >
            <ImageView src={src} loaded={loaded} />
          </button>
        ))}
      </div>
      {viewer && (
        <dialog
          className="photo-viewer"
          ref={dialog}
          aria-label="Chat photo"
          onClose={() => view(undefined)}
          onClick={(e) => {
            if (e.target === e.currentTarget) view(undefined)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') move(-1)
            if (e.key === 'ArrowRight') move(1)
          }}
        >
          <div className="row">
            {viewer.photos.length > 1 && (
              <>
                <Action label="Previous photo" onClick={() => move(-1)}>
                  <ChevronLeft />
                </Action>
                <small aria-live="polite">
                  {viewer.index + 1} / {viewer.photos.length}
                </small>
                <Action label="Next photo" onClick={() => move(1)}>
                  <ChevronRight />
                </Action>
              </>
            )}
            <span className="grow" />
            <Action label="Close photo" onClick={() => view(undefined)}>
              <X />
            </Action>
          </div>
          <ImageView src={viewer.photos[viewer.index]} />
        </dialog>
      )}
    </>
  )
}
