import assert from 'node:assert/strict'
import test from 'node:test'
import { Script } from 'node:vm'
import { Window } from 'happy-dom'
import { readLivePosts } from '../src/livePosts.ts'

// Like executeScript, run just the serialized function without this module's bindings.
const reader = new Script('(' + readLivePosts.toString() + ')()')
function read(url: string, html: string): ReturnType<typeof readLivePosts> {
  const page = new Window({
    url,
    settings: { enableJavaScriptEvaluation: false, enableImageFileLoading: false },
  })
  try {
    const { document, location } = page
    document.body.innerHTML = html
    for (const image of document.querySelectorAll('img[data-width]')) {
      Object.defineProperty(image, 'naturalWidth', {
        value: Number(image.getAttribute('data-width')),
      })
    }
    const before = document.body.innerHTML
    const result = reader.runInNewContext({ document, location, URL, URLSearchParams })
    assert.equal(document.body.innerHTML, before)
    return JSON.parse(JSON.stringify(result))
  } finally {
    page.close()
  }
}

test('Instagram reads the inner caption without the handle, more button or profile image', () => {
  const posts = read(
    'https://www.instagram.com/',
    `
    <article>
      <a href="/author.one/"><span dir="auto"><span dir="auto">author.one</span></span></a>
      <a href="/p/id_1/?tracking=1"><time datetime="2026-04-03T18:10:00Z">1h</time></a>
      <img data-width="150" src="https://a.cdninstagram.com/avatar">
      <img data-width="800" src="https://a.cdninstagram.com.example.org/post">
      <img data-width="800" src="https://a.cdninstagram.com/post">
      <span dir="auto">
        <div><span dir="auto">Árboles y luz</span></div>
        <div><span dir="auto">more</span></div>
      </span>
    </article>
    <article><a href="/p/id_1/"></a></article>
  `,
  )
  assert.deepEqual(posts, [
    {
      source: 'instagram',
      url: 'https://www.instagram.com/p/id_1/',
      title: 'Árboles y luz',
      author: '@author.one',
      date: '2026-04-03',
      stamp: '1h',
      image: 'https://a.cdninstagram.com/post',
    },
  ])
})

test('Instagram accepts a reel poster and falls back to the post URL without text', () => {
  const [reel] = read(
    'https://www.instagram.com/',
    `
    <article>
      <a href="/author/reel/id-2/"></a>
      <video poster="http://a.fbcdn.net/insecure"></video>
      <video poster="https://a.fbcdn.net/poster"></video>
    </article>
  `,
  )
  assert.equal(reel.image, 'https://a.fbcdn.net/poster')
  assert.equal(reel.url, 'https://www.instagram.com/reel/id-2/')
  assert.equal(reel.title, reel.url)
})

test('X reads language-tagged content under a link role without a timestamp or test ID', () => {
  const posts = read(
    'https://x.com/home',
    `
    <article role="link">
      <a href="/author/status/1234567890123456789/photo/1"><span lang="en">link label</span></a>
      <div lang="ja">こんにちは</div>
      <img src="https://pbs.twimg.com/profile_images/author">
      <img src="https://pbs.twimg.com/media/item?name=large">
    </article>
  `,
  )
  assert.deepEqual(posts, [
    {
      source: 'x',
      url: 'https://x.com/author/status/1234567890123456789',
      title: 'こんにちは',
      author: '@author',
      avatar: 'https://pbs.twimg.com/profile_images/author',
      image: 'https://pbs.twimg.com/media/item?name=large',
    },
  ])
})

test('YouTube reads only valid titled Watch Later rows without thumbnail requests', () => {
  const html = `
    <ytd-playlist-video-renderer>
      <a id="video-title" href="/watch?v=_abcd-12345&list=WL">Title</a>
      <ytd-channel-name><a>Channel</a></ytd-channel-name>
      <img src="https://i.ytimg.com/image">
    </ytd-playlist-video-renderer>
    <ytd-playlist-video-renderer><a id="video-title" href="/watch?v=short">Bad ID</a></ytd-playlist-video-renderer>
    <ytd-playlist-video-renderer><a id="video-title" href="/watch?v=abcdefghijk"> </a></ytd-playlist-video-renderer>
  `
  assert.deepEqual(read('https://www.youtube.com/playlist?list=WL', html), [
    {
      source: 'youtube',
      url: 'https://www.youtube.com/watch?v=_abcd-12345',
      title: 'Title',
      video: '_abcd-12345',
      author: 'Channel',
    },
  ])
  assert.deepEqual(read('https://www.youtube.com/', html), [])
  assert.deepEqual(read('https://www.youtube.com/playlist?list=other', html), [])
})

test('only home feeds qualify, excluding hidden, external and dialog posts', () => {
  const article = '<article><a href="/a/status/1"></a><a href="/p/id/"></a></article>'
  for (const url of [
    'https://x.com/messages',
    'http://x.com/',
    'https://x.com.example.org/',
    'https://www.instagram.com/direct/inbox/',
    'https://www.instagram.com/p/id/',
  ])
    assert.deepEqual(read(url, article), [])
  assert.deepEqual(
    read(
      'https://x.com/',
      `
    <div hidden>${article}</div>
    <div role="dialog">${article}</div>
    <article><a href="https://example.org/a/status/1"></a></article>
  `,
    ),
    [],
  )
})

test('the limit counts distinct rendered posts in document order', () => {
  const item = (id: number) => '<article><a href="/author/status/' + id + '"></a></article>'
  const posts = read(
    'https://x.com/',
    item(1) + Array.from({ length: 60 }, (_, i) => item(i + 1)).join(''),
  )
  assert.equal(posts.length, 50)
  assert.equal(posts[0].url, 'https://x.com/author/status/1')
  assert.equal(posts[49].url, 'https://x.com/author/status/50')
})

test('X uses individual reply and like buttons inside the aggregate engagement label', () => {
  const [post] = read(
    'https://x.com/home',
    `<article><a href="/author/status/1">3m</a>
  <div role="group" aria-label="2 replies, 6 reposts, 10 likes">
   <button aria-label="2 replies. Reply">2</button>
   <button aria-label="6 reposts. Repost">6</button>
   <button aria-label="10 likes. Like">10</button>
  </div></article>`,
  )
  assert.equal(post.stamp, '3m')
  assert.equal(post.likes, '10')
  assert.equal(post.replies, '2')
})
