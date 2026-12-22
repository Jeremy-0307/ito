import 'fake-indexeddb/auto'
import { createStore, entries } from 'idb-keyval'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clearHistory,
  loadHistory,
  listHistory,
  mergeHistory,
  saveHistory,
} from '../src/localHistory.ts'
import type { ChatRow, Line } from '../src/direct.ts'

const key = 'whatsapp/peer@test'
const row: ChatRow = {
  site: 'whatsapp',
  name: 'Same name',
  preview: 'Latest',
  time: '09:05',
  unread: true,
}
const msg = (id: string, threadKey = key): Line => ({ id, threadKey, text: id, outgoing: false })
const raw = (text: string): Line => ({ text, outgoing: false })
const pixels = 'data:image/jpeg;base64,/9j/2Q=='
const photoUrl = 'https://pbs.twimg.com/media/picture?token=temporary'
const disk = () => entries(createStore('ito-history-v1', 'threads'))

test('history matches overlapping windows in both directions, preserving repeated replies', () => {
  const older = ['one', 'ok', 'ok'].map(raw)
  const newer = ['ok', 'ok', 'last'].map(raw)
  const both = [...older, raw('last')]
  assert.deepEqual(mergeHistory(older, newer), both)
  assert.deepEqual(mergeHistory(newer, older), both)
  assert.deepEqual(mergeHistory(both, both), both)
  assert.deepEqual(mergeHistory(both, older.slice(1)), both)
  assert.deepEqual(mergeHistory(older, [raw('unrelated')]), [raw('unrelated')])
  const a = msg('a')
  const b = { ...msg('b'), text: a.text }
  const edit = { ...b, text: 'edited' }
  assert.deepEqual(mergeHistory([a, b], [edit, edit]), [a, edit])
  assert.throws(() => mergeHistory([a], [msg('a', 'whatsapp/other@test')]))
})

test('identically named chats and overlapping message IDs never cross account boundaries', async () => {
  await clearHistory()
  const second = 'whatsapp/other@test'
  await saveHistory(row, [msg('one')])
  await saveHistory(row, [{ ...msg('one', second), text: 'Other source' }])
  assert.deepEqual(await loadHistory(row), [])
  assert.deepEqual(await loadHistory(row, key), [msg('one')])
  assert.equal((await loadHistory({ ...row, threadKey: second }))[0].text, 'Other source')
  await assert.rejects(saveHistory({ ...row, threadKey: second }, [msg('incorrect')]))
  await assert.rejects(saveHistory(row, [msg('a'), msg('b', second)]))
  await saveHistory({ ...row, threadKey: key }, [raw('Unverified')])
  assert.deepEqual(await loadHistory(row, key), [msg('one')])
  const ig: ChatRow = { ...row, site: 'instagram' }
  const igKey = '/direct/t/12'
  await saveHistory(ig, [msg('ig', igKey)])
  assert.deepEqual(await loadHistory(ig, igKey), [msg('ig', igKey)])
  const x: ChatRow = { ...row, site: 'x', path: '/i/chat/one-two/' }
  await saveHistory(x, [raw('X')])
  assert.equal((await loadHistory(x))[0].text, 'X')
  await assert.rejects(saveHistory(x, [msg('wrong', '/i/chat/another')]))
  assert.equal((await listHistory()).length, 4)
  await clearHistory()
  assert.deepEqual(await listHistory(), [])
  assert.deepEqual(await loadHistory(x), [])
})

test('directory stores safe metadata and canonical posts while live images stay in memory', async () => {
  await clearHistory()
  const source = { ...row, avatar: 'https://cdn.invalid/private', messages: [raw('do not store')] }
  const line = {
    ...msg('1'),
    text: 'See https://youtu.be/abcdefghijk?si=private',
    image: 'https://cdn.invalid/image',
    links: ['https://instagram.com/reel/sample/?key=private', 'https://cdn.invalid/post'],
  }
  assert.deepEqual(await saveHistory(source, [line]), [line])
  const [record] = await listHistory()
  assert.deepEqual(record, { ...row, threadKey: key, unread: false })
  const [stored] = await loadHistory(record)
  assert.equal(stored.text, 'See https://www.youtube.com/watch?v=abcdefghijk')
  assert.deepEqual(stored.links, ['https://www.instagram.com/reel/sample/'])
  assert.equal(stored.image, undefined)
  assert.doesNotMatch(JSON.stringify(stored), /private|cdn.invalid/)
})

test('parallel older and newer captures preserve both sides, including disjoint dated windows', async () => {
  await clearHistory()
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((id, index) => ({
    ...msg(id),
    time: '09:0' + index,
  }))
  await saveHistory(row, [b, c, d])
  await Promise.all([saveHistory(row, [a, b]), saveHistory(row, [d, e])])
  const old = { ...msg('first'), time: '08:00' }
  assert.deepEqual(await saveHistory(row, [old]), [old, a, b, c, d, e])
  assert.deepEqual(await loadHistory(row, key), [old, a, b, c, d, e])
  const huge = Array.from({ length: 2600 }, (_, i) => msg(String(i)))
  await saveHistory(row, huge)
  assert.deepEqual(await loadHistory(row, key), huge.slice(-2500))
})

test('repeated ephemeral cards do not duplicate cached text and ID anchors fill gaps', async () => {
  await clearHistory()
  const [a, b, c] = ['1', '2', '3'].map((id) => msg(id))
  assert.deepEqual(mergeHistory([a, c], [a, b, c]), [a, b, c])
  const ig: ChatRow = { ...row, site: 'instagram' }
  const threadKey = '/direct/t/example'
  const window = [
    { ...raw('before'), threadKey },
    { ...raw(''), threadKey, image: 'https://cdn.invalid/signed' },
    { ...raw('after'), threadKey },
  ]
  await saveHistory(ig, window)
  assert.deepEqual(await saveHistory(ig, window), window)
  assert.deepEqual(await loadHistory(ig, threadKey), [window[0], window[2]])
})

test('opaque WhatsApp IDs keep earlier pages when the rendered window shrinks', async () => {
  await clearHistory()
  const page = (ids: string[]) =>
    ids.map((text) => ({
      ...raw(text),
      id: text.padStart(text === 'one' ? 32 : 22, '0'),
    }))
  const middle = await saveHistory(row, page(['two', 'three']))
  assert.ok(middle[0].threadKey)
  await Promise.all([
    saveHistory(row, page(['one', 'two'])),
    saveHistory(row, page(['three', 'four'])),
  ])
  const shrunk = await saveHistory(row, page(['three']))
  assert.deepEqual(
    shrunk.map((m) => m.text),
    ['one', 'two', 'three', 'four'],
  )
  assert.ok(shrunk.every((m) => m.threadKey === middle[0].threadKey))
  const other = await saveHistory(row, page(['different']))
  assert.notEqual(other[0].threadKey, middle[0].threadKey)
  await assert.rejects(saveHistory(row, page(['two', 'different'])))
  assert.equal((await listHistory()).length, 2)
  assert.deepEqual(await loadHistory(row, middle[0].threadKey), shrunk)
  await clearHistory()
  const reset = await saveHistory(row, page(['three']))
  assert.notEqual(reset[0].threadKey, middle[0].threadKey)
  assert.equal(reset.length, 1)
})

const direct: ChatRow = { ...row, site: 'instagram' }
const threadKey = '/direct/t/example'
const ig = (text: string): Line => ({ ...raw(text), threadKey })

test('Instagram older windows prefer the leading overlap when both edges repeat', async () => {
  await clearHistory()
  const old = ['ok', 'latest', 'ok'].map(ig)
  const page = ['ok', 'earlier', 'ok'].map(ig)
  const all = ['ok', 'earlier', 'ok', 'latest', 'ok'].map(ig)
  await saveHistory(direct, old)
  assert.deepEqual(await saveHistory(direct, page, 'earlier'), all)
  assert.deepEqual(await saveHistory(direct, old), all)
  assert.deepEqual(await saveHistory(direct, page, 'earlier'), all)
  assert.deepEqual(await loadHistory(direct, threadKey), all)
})

test('a repeated reply at the newest edge cannot move an older Instagram page to the end', () => {
  const old = ['recent', 'ok'].map(ig)
  const page = ['ok', 'earlier'].map(ig)
  assert.deepEqual(mergeHistory(old, page, 'earlier'), [...page, ...old])
  assert.deepEqual(mergeHistory(old, page), [...old, page[1]])
})

test('Instagram retains distinct cards only while the verified conversation stays open', async () => {
  await clearHistory()
  const photo = (n: number, token: string): Line => ({
    ...ig(''),
    image: 'https://images.cdninstagram.com/picture' + n + '.jpg?token=' + token,
  })
  const visible = await saveHistory(direct, [photo(2, 'old'), photo(3, 'old')])
  const page = [photo(1, 'new'), photo(2, 'new')]
  const all = await saveHistory(direct, page, 'earlier', visible)
  assert.deepEqual(all, [...page, photo(3, 'old')])
  assert.deepEqual(await saveHistory(direct, [photo(3, 'new')], 'refresh', all), [
    ...page,
    photo(3, 'new'),
  ])
  assert.deepEqual(await loadHistory(direct, threadKey), [])
  const other = { ...photo(4, 'new'), threadKey: '/direct/t/other' }
  assert.deepEqual(await saveHistory(direct, [other], 'refresh', all), [other])
})

test('an Instagram card arriving between already known texts does not duplicate a page', async () => {
  await clearHistory()
  const prior = ['anchor one', 'ok', 'ok', 'anchor two', 'latest'].map(ig)
  const post = {
    ...ig(''),
    links: ['https://www.instagram.com/reel/example/'],
    image: 'https://images.cdninstagram.com/post.jpg?private',
  }
  const page = [ig('earlier'), ...prior.slice(0, 3), post, prior[3]]
  await saveHistory(direct, prior)
  const loaded = await saveHistory(direct, page, 'earlier')
  assert.deepEqual(loaded, [...page, prior[4]])
  assert.deepEqual(await saveHistory(direct, prior, 'refresh', loaded), loaded)
  const stored = await loadHistory(direct, threadKey)
  assert.equal(stored.length, loaded.length)
  assert.doesNotMatch(JSON.stringify(stored), /private|cdninstagram/)
  assert.deepEqual(stored[4].links, post.links)
})

test('X backfill and refresh use IDs, preserve identical messages and reject a changed route', async () => {
  await clearHistory()
  const path = '/i/chat/11-22'
  const x: ChatRow = { ...row, site: 'x', path }
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => ({ ...msg(id, path), text: 'ok' }))
  await saveHistory(x, [b, c])
  const edit = { ...c, text: 'edited' }
  await Promise.all([saveHistory(x, [a, b], 'earlier'), saveHistory(x, [edit, d])])
  assert.deepEqual(await loadHistory(x), [a, b, edit, d])
  await assert.rejects(saveHistory(x, [msg('a', '/i/chat/11-33')], 'earlier'))
  assert.deepEqual(await loadHistory(x), [a, b, edit, d])
})

test('X keeps photos and albums through paging and refresh only on the verified route', async () => {
  await clearHistory()
  const path = '/i/chat/11-22'
  const x: ChatRow = { ...row, site: 'x', path }
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => msg(id, path))
  const photo = { ...msg('image-only', path), text: '', image: pixels }
  const album = { ...b, image: photoUrl, images: [photoUrl, pixels] }
  const first = await saveHistory(x, [album, photo, c])
  const earlier = await saveHistory(x, [a, b], 'earlier', first)
  assert.deepEqual(earlier, [a, album, photo, c])
  const refresh = await saveHistory(x, [c, d], 'refresh', earlier)
  assert.deepEqual(refresh, [a, album, photo, c, d])
  const newer = { ...photo, image: photoUrl }
  const before = await disk()
  assert.deepEqual(
    await saveHistory({ ...x, preview: 'image-only' }, [newer], 'refresh', refresh),
    [a, album, newer, c, d],
  )
  assert.deepEqual(await disk(), before)
  assert.doesNotMatch(JSON.stringify(before), /image-only|data:|9j|twimg|temporary/)
  assert.deepEqual(await loadHistory(x), [a, b, c, d])
  assert.deepEqual(await saveHistory(x, [c, d]), [a, b, c, d])
  const other = '/i/chat/11-33'
  const changed = msg('b', other)
  assert.deepEqual(await saveHistory({ ...x, path: other }, [changed], 'refresh', refresh), [
    changed,
  ])
  await assert.rejects(saveHistory(x, [changed], 'refresh', refresh))
})

test('a stale photo window cannot revert a text edit saved in another tab', async () => {
  await clearHistory()
  const path = '/i/chat/11-22'
  const x: ChatRow = { ...row, site: 'x', path }
  const [a, b, c] = ['a', 'b', 'c'].map((id) => msg(id, path))
  const edit = { ...a, text: 'edited' }
  const photo = { ...msg('p', path), text: '', image: photoUrl }
  const previous = await saveHistory(x, [a, photo, b])
  await saveHistory(x, [edit, b])
  const refreshed = await saveHistory(x, [b, c], 'refresh', previous)
  assert.deepEqual(refreshed, [edit, photo, b, c])
  assert.deepEqual(await loadHistory(x), [edit, b, c])
})

test('media URLs repeated in message fields leave no photo-only record after sanitizing', async () => {
  await clearHistory()
  const photo = {
    ...msg('private-id'),
    image: pixels,
    text: pixels + ' ' + photoUrl,
    links: [pixels, photoUrl],
  }
  const caption = { ...msg(pixels), image: pixels, text: 'caption' }
  const previous = await saveHistory(row, [photo, caption])
  const before = await disk()
  assert.doesNotMatch(JSON.stringify(before), /private-id|twimg|temporary|data:|9j/)
  assert.deepEqual(await loadHistory(row, key), [{ ...raw('caption'), threadKey: key }])
  await saveHistory({ ...row, preview: 'unrelated' }, [photo], 'refresh', previous)
  assert.deepEqual(await disk(), before)
})

test('a WhatsApp peer can page through photos without saving a directory entry or pixels', async () => {
  await clearHistory()
  const photo = (id: string) => ({ ...msg(id), image: pixels, text: '' })
  const first = await saveHistory(row, [photo('p'), photo('q')])
  const earlier = await saveHistory(row, [photo('o'), photo('p')], 'earlier', first)
  assert.deepEqual(earlier, [photo('o'), photo('p'), photo('q')])
  assert.deepEqual(await disk(), [])
  const latest = await saveHistory(row, [msg('text')], 'refresh', earlier)
  assert.deepEqual(latest, [...earlier, msg('text')])
  assert.deepEqual(await loadHistory(row, key), [msg('text')])
  const different = msg('text', 'whatsapp/another@test')
  assert.deepEqual(await saveHistory(row, [different], 'refresh', latest), [different])
})

test('overlapping opaque WhatsApp photo IDs bridge pages only in the open chat', async () => {
  await clearHistory()
  const item = (text: string) => ({ ...raw(text), id: text.padStart(22, '0') })
  const photo = (id: string) => ({ ...item(id), text: '', image: pixels, author: 'private-author' })
  const p = photo('image-one'),
    q = photo('image-two'),
    r = photo('image-three')
  const a = item('first'),
    b = item('second'),
    c = item('third')
  const ids = (lines: Line[]) => lines.map((m) => m.id)
  const first = await saveHistory(row, [p, q])
  assert.deepEqual(await disk(), [])
  const next = await saveHistory(row, [q, b], 'refresh', first)
  assert.deepEqual(ids(next), ids([p, q, b]))
  const before = await disk()
  const more = await saveHistory(row, [r, p], 'earlier', next)
  assert.deepEqual(ids(more), ids([r, p, q, b]))
  assert.deepEqual(await disk(), before)
  const earlier = await saveHistory(row, [a, r], 'earlier', more)
  const all = await saveHistory(row, [b, c], 'refresh', earlier)
  assert.deepEqual(ids(all), ids([a, r, p, q, b, c]))
  assert.equal(all.filter((m) => m.image === pixels).length, 3)
  assert.ok(all.every((m) => m.threadKey === first[0].threadKey))
  assert.deepEqual(ids(await loadHistory(row, all[0].threadKey)), ids([a, b, c]))
  assert.doesNotMatch(JSON.stringify(await disk()), /image-|data:|9j|private-author/)
  const other = item('unrelated')
  const separate = await saveHistory(row, [other], 'refresh', all)
  assert.deepEqual(ids(separate), [other.id])
  await assert.rejects(saveHistory(row, [r, other], 'earlier', all))
  assert.deepEqual(ids(await saveHistory(row, [p])), [p.id])
})

test('a photo-only WhatsApp window can reconnect with older saved texts by exact ID', async () => {
  await clearHistory()
  const a = { ...raw('first'), id: '1111111111111111' }
  const b = { ...raw('second'), id: '2222222222222222' }
  const p = { ...raw(''), id: '3333333333333333', image: pixels }
  const q = { ...raw(''), id: '4444444444444444', image: pixels }
  const saved = await saveHistory(row, [a, b])
  const live = await saveHistory(row, [p, q])
  const earlier = await saveHistory(row, [b, p], 'earlier', live)
  assert.deepEqual(
    earlier.map((m) => m.id),
    [a.id, b.id, p.id, q.id],
  )
  assert.ok(earlier.every((m) => m.threadKey === saved[0].threadKey))
  assert.deepEqual(await loadHistory(row, saved[0].threadKey), saved)
  assert.equal((await listHistory()).length, 1)
})

test('ID-less albums with the same first image remain distinct during a live read', async () => {
  await clearHistory()
  const first = { ...ig(''), image: pixels, images: [pixels, photoUrl] }
  const second = { ...first, images: [pixels, photoUrl.replace('picture', 'another')] }
  const previous = await saveHistory(direct, [first])
  const refresh = await saveHistory(direct, [second], 'refresh', previous)
  assert.deepEqual(refresh, [first, second])
  assert.deepEqual(await saveHistory(direct, [second], 'refresh', refresh), refresh)
  assert.deepEqual(await disk(), [])
})

const card = (image: string, text = image): Line => ({
  ...ig(text),
  time: '', // Instagram renders an empty timestamp when no <time> is present.
  image: 'https://images.cdninstagram.com/' + image + '.jpg?token=temporary',
})

test('older Instagram pages restore cached card images without duplicating the original rows', async () => {
  for (const repeated of [false, true]) {
    await clearHistory()
    const [z, a, b, c] = ['z', 'a', 'b', 'c'].map((name) => card(name, repeated ? 'author' : name))
    await saveHistory(direct, [a, b, c])
    const previous = await saveHistory(direct, [b, c])
    assert.deepEqual(previous, [ig(a.text), b, c])
    const earlier = await saveHistory(direct, [z, a, b], 'earlier', previous)
    assert.deepEqual(earlier, [z, a, b, c])
    const refresh = await saveHistory(direct, [z, a, b], 'refresh', earlier)
    assert.deepEqual(refresh, earlier)
    assert.deepEqual(
      await loadHistory(direct, threadKey),
      [z, a, b, c].map((m) => ig(m.text)),
    )
  }
})

test('a verified Instagram run with repeated authors merges once before thumbnail removal', async () => {
  await clearHistory()
  const [z, a, b, c, d] = [
    card('z'),
    card('a', 'author'),
    card('b'),
    card('c', 'author'),
    card('d'),
  ]
  const prior = await saveHistory(direct, [a, b, c])
  const result = await saveHistory(direct, [z, a, d, b], 'earlier', prior)
  assert.deepEqual(result, [z, a, d, b, c])
  assert.deepEqual(
    await loadHistory(direct, threadKey),
    [z, a, d, b, c].map((m) => ig(m.text)),
  )
})

test('a concurrent Instagram history update survives merging a stale in-memory page', async () => {
  await clearHistory()
  const [z, a, b, c, d] = ['z', 'a', 'b', 'c', 'd'].map((key) => card(key))
  const prior = await saveHistory(direct, [a, b, c])
  await saveHistory(direct, [c, d], 'refresh', prior)
  await saveHistory(direct, [z, a, b], 'earlier', prior)
  assert.deepEqual(
    await loadHistory(direct, threadKey),
    [z, a, b, c, d].map((m) => ig(m.text)),
  )
})
