import { test } from 'node:test'
import assert from 'node:assert/strict'
import { embedFor, postFromUrl, sharedPosts } from '../src/embeds.ts'

test('embeds are built from post IDs, without the original tracking parameters', () => {
  for (const url of [
    'https://www.youtube.com/watch?v=abcdefghijk&list=WL',
    'https://youtu.be/abcdefghijk?si=ignored',
    'https://m.youtube.com/shorts/abcdefghijk',
  ]) {
    const video = postFromUrl(url)!
    assert.equal(embedFor(video)?.src, 'https://www.youtube-nocookie.com/embed/abcdefghijk')
    assert.equal(embedFor({ ...video, restricted: true }), undefined)
    assert.equal(embedFor({ ...video, source: 'instagram' }), undefined)
  }
  const reel = postFromUrl('https://www.instagram.com/writer/reel/abc-23_/?igsh=ignored')!
  assert.equal(embedFor(reel)?.src, 'https://www.instagram.com/reel/abc-23_/embed/captioned/')
  const post = postFromUrl('https://twitter.com/writer/status/1234567890123456789/photo/1?s=20')!
  assert.equal(post.url, 'https://x.com/writer/status/1234567890123456789')
  assert.match(
    embedFor(post, true)!.src,
    /^https:\/\/platform\.twitter\.com\/embed\/Tweet\.html\?.*theme=light&id=1234567890123456789$/,
  )
})

test('unrelated and malformed links stay plain text', () => {
  for (const raw of [
    'javascript:alert(1)',
    'https://x.com.example.org/author/status/23',
    'https://www.instagram.com/direct/t/23/',
    'https://www.instagram.com/share/reel/Abc/',
    'https://example.org/?next=https://x.com/name/status/23',
    'https://instagram.com:7777/p/abc/',
    'https://x.com@instagram.com/p/abc/',
    'https://youtube.com/playlist?list=WL',
    'https://youtube.com/watch?v=invalid',
    'https://youtu.be/abcdefghijk/redirect',
    'https://x.com/writer/status/23%2Fother',
  ]) {
    assert.equal(postFromUrl(raw), undefined)
    assert.deepEqual(sharedPosts(raw), [raw])
  }
})

test('messages preserve words and punctuation, deduplicate card permalinks, and avoid unrelated URLs', () => {
  const parts = sharedPosts(
    'Look (https://www.instagram.com/p/Abc/?igsh=ignored), then www.x.com/user/status/22!',
    ['https://instagram.com/p/Abc/', 'https://example.org/'],
  )
  assert.deepEqual(
    parts.map((p) => (typeof p === 'string' ? p : p.url)),
    ['Look (', 'https://www.instagram.com/p/Abc/', '), then ', 'https://x.com/user/status/22', '!'],
  )
  assert.deepEqual(sharedPosts('', ['https://youtu.be/abcdefghijk']), [
    postFromUrl('https://www.youtube.com/watch?v=abcdefghijk'),
  ])
})
