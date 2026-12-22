import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { collect, matches, openSource, addresses } from '../src/live.ts'
import { selectedThread } from '../src/direct.ts'
import { mixPosts, defaultWeights, sources } from '../src/balance.ts'

test('the extension has only the four source origins, with no global scripts, cookies or broad tab access', () => {
  const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'))
  assert.deepEqual(
    manifest.host_permissions.sort(),
    Object.values(addresses)
      .map((url) => new URL(url).origin + '/*')
      .sort(),
  )
  assert.deepEqual(manifest.permissions, ['scripting'])
  assert.equal(manifest.content_scripts, undefined)
  assert.match(manifest.content_security_policy.extension_pages, /connect-src 'none'/)
  assert.ok(matches('x', 'https://x.com/home?lang=en'))
  assert.ok(matches('instagram', 'https://www.instagram.com/'))
  assert.ok(matches('youtube', 'https://www.youtube.com/playlist?list=WL'))
  assert.ok(!matches('youtube', 'https://www.youtube.com/playlist?list=LL'))
  assert.ok(!matches('x', 'https://x.com/messages'))
  assert.ok(!matches('instagram', 'https://www.instagram.com/direct/inbox/'))
  assert.ok(!matches('whatsapp', 'https://web.whatsapp.com.example.org/'))
})

test('scans isolate the inbox, remove stale posts, and group authors by service', async (t) => {
  let page = 1
  const tabs = [
    { id: 1, url: addresses.instagram },
    { id: 2, url: addresses.x },
    { id: 3, url: addresses.youtube },
    { id: 4, url: addresses.whatsapp },
    { id: 5, url: 'https://x.com/messages', lastAccessed: 100 },
    { id: 6, url: addresses.instagram, incognito: true, lastAccessed: 200 },
  ]
  const calls: number[] = []
  const selected: number[] = []
  const origins: string[] = []
  const api = {
    tabs: {
      query: async ({ url }: { url: string }) => {
        origins.push(url)
        return tabs.filter((t) => t.url.startsWith(url.slice(0, -1)))
      },
      get: async (id: number) => tabs.find((t) => t.id === id),
      update: async (id: number) => {
        selected.push(id)
      },
    },
    windows: { update: async () => {} },
    scripting: {
      executeScript: async ({
        target: { tabId },
        func,
        args,
      }: {
        target: { tabId: number }
        func: unknown
        args?: unknown[]
      }) => {
        calls.push(tabId)
        if (tabId === 4) {
          if (func === selectedThread) {
            assert.equal(args?.[0], 'whatsapp')
            return [{ result: (args[1] as { name: string }).name === 'A' ? [] : null }]
          }
          return [{ result: [{ name: 'A', time: '10:20', preview: 'B', unread: false }] }]
        }
        if (page === 2 && tabId === 2) throw new Error('Source unavailable')
        const source = ['', 'instagram', 'x', 'youtube'][tabId]
        const post = { source, url: source + page, title: String(page), author: 'A' }
        return [{ result: [post, post] }]
      },
    },
  }
  Object.assign(globalThis, { chrome: api })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'chrome')
  })
  const feed = await collect(false)
  assert.deepEqual(calls.sort(), [1, 2, 3])
  assert.equal(
    origins.some((o) => o.includes('whatsapp')),
    false,
  )
  assert.equal(feed.library.entries.length, 3)
  assert.equal(feed.library.channels.length, 3)
  assert.deepEqual(
    mixPosts(feed.library.entries, defaultWeights, sources).map((p) => p.source),
    ['instagram', 'x', 'youtube'],
  )
  assert.deepEqual(feed.chats, [])
  page = 2
  tabs[0].url = 'https://www.instagram.com/direct/inbox/'
  const refreshed = await collect(false)
  assert.equal(refreshed.sources.x?.status, 'unavailable')
  assert.equal(refreshed.sources.instagram?.status, 'closed')
  assert.deepEqual(
    refreshed.library.entries.map((e) => e.url),
    ['youtube2'],
  )
  calls.length = 0
  const inbox = await collect(true)
  assert.deepEqual(calls, [4, 1])
  assert.equal(inbox.chats[0].name, 'A')
  assert.deepEqual(inbox.library.entries, [])
  assert.deepEqual(selected, [])
  assert.equal(await openSource('whatsapp', { name: 'A', tab: 4 }), true)
  assert.deepEqual(selected, [4])
  assert.equal(await openSource('whatsapp', { name: 'A', tab: 2 }), false)
  assert.equal(await openSource('whatsapp', { name: 'B', tab: 4 }), false)
  assert.deepEqual(selected, [4])
  assert.deepEqual(calls, [4, 1, 4, 4])
})
