import test from 'node:test'
import assert from 'node:assert/strict'
import { combinedLibrary, bookmarked } from '../src/combined.ts'
import { empty, type Library } from '../src/data.ts'
import { toLibrary } from '../src/live.ts'
import { mixPosts, sources, defaultWeights } from '../src/balance.ts'

test('fresh posts mix with saved YouTube links without persisting posts or losing imported details', () => {
  const saved: Library = {
    entries: [{ source: 'youtube', url: 'video', title: 'Old', channel: 'channel', duration: 30 }],
    channels: [{ id: 'channel', name: 'Author' }],
    chats: [{ name: 'Local', messages: [] }],
  }
  const before = structuredClone(saved)
  const fresh = toLibrary([
    { source: 'instagram', url: 'photo', title: 'Photo', author: '@one' },
    { source: 'x', url: 'post', title: 'Post', author: '@one' },
    { source: 'youtube', url: 'video', title: 'New', author: 'Author' },
  ])
  const result = combinedLibrary(saved, fresh)
  assert.equal(result.entries.length, 3)
  assert.equal(result.channels.length, 3)
  const video = result.entries.find((item) => item.url === 'video')!
  assert.equal(video.title, 'New')
  assert.equal(video.duration, 30)
  assert.equal(video.channel, 'channel')
  assert.deepEqual(
    mixPosts(result.entries, defaultWeights, sources).map((v) => v.source),
    ['instagram', 'x', 'youtube'],
  )
  assert.deepEqual(saved, before)
  assert.equal(combinedLibrary(saved, empty), saved)
  assert.deepEqual(
    bookmarked(['video', 'photo'], [fresh.entries[0]], saved).map((e) => e.url),
    ['video', 'photo'],
  )
})

import { parseSnapshot } from '../src/snapshot.ts'

test('snapshot input drops other origins, deduplicates posts and keeps chat previews separate', () => {
  const photo = {
    source: 'instagram',
    url: 'https://www.instagram.com/p/abc/',
    title: 'Photo',
    image: 'https://untrusted.example.com/opaque',
  }
  const { feed, inbox } = parseSnapshot(
    JSON.stringify({
      instagram: [
        photo,
        photo,
        { ...photo, url: 'https://www.instagram.com/direct/inbox/' },
        { ...photo, url: 'https://www.instagram.com.fake.net/p/abc/' },
      ],
      x: [{ source: 'x', url: 'javascript:alert(1)', title: 'bad' }],
      whatsapp: [{ name: 'Local', preview: 'Only this\nHidden', time: '11:00', unread: true }],
    }),
  )
  assert.equal(feed.library.entries.length, 1)
  assert.equal(feed.library.entries[0].image, undefined)
  assert.equal(feed.sources.instagram?.count, 1)
  assert.equal(JSON.stringify(feed).includes('Only this'), false)
  assert.equal(inbox.chats[0].preview, 'Only this')
  assert.equal(inbox.library.entries.length, 0)
  assert.throws(() => parseSnapshot('{}'))
})
