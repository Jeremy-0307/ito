import { Maximize2, Play } from 'lucide-react'
import { useApp } from './state'
import { Brand } from './ui'
import { sharedPosts, type embedFor } from './embeds'

export function MessageText({ text, links }: { text: string; links?: string[] }) {
  const { open } = useApp()
  return (
    <p dir="auto">
      {sharedPosts(text, links).map((part, i) =>
        typeof part === 'string' ? (
          part
        ) : (
          <button
            key={i}
            className="shared-post"
            type="button"
            title={part.url}
            onClick={() => open(part)}
          >
            <Brand source={part.source} />
            {part.title}
            {part.video || part.reel ? <Play /> : <Maximize2 />}
          </button>
        ),
      )}
    </p>
  )
}

// Only mount a provider frame after the user has opened this specific post.
// Closing the dialog destroys the player even if the feed has refreshed.
export function PostViewer({ embed }: { embed: NonNullable<ReturnType<typeof embedFor>> }) {
  return (
    <iframe
      className={'post-viewer ' + embed.source}
      src={embed.src}
      title={embed.title}
      referrerPolicy={embed.source === 'youtube' ? 'strict-origin' : 'no-referrer'}
      allow="fullscreen; picture-in-picture; encrypted-media"
      allowFullScreen
    />
  )
}
