import test from 'node:test'
import assert from 'node:assert/strict'
import { clock, link, merge, normalized, parseChat, parseLibrary } from '../src/data.ts'

test('canonical watch links deduplicate across exports and optional tracking parameters', () => {
  const id = 'A'.repeat(11)
  const json = parseLibrary(
    JSON.stringify([{ video_id: id, title: 'A, B', extra: 'discard', tags: ['A'] }]),
  )
  const csv = parseLibrary('Video ID,Time Added\n' + id + ',2020-01-01')
  const entry = json.entries[0]
  assert.equal(merge(json, csv).entries.length, 1)
  assert.equal(entry.url, link('https://youtu.be/' + id + '?si=abc', '')?.url)
  assert.equal(entry.channel, undefined)
  assert.equal('extra' in entry, false)
  assert.deepEqual(entry.tags, ['A'])
})

test('channel names that happen to match are not merged', () => {
  const channels = parseLibrary('channel_id,channel\na,Something\nb,Something')
  assert.equal(merge(channels, channels).channels.length, 2)
  assert.equal(normalized('CAFÉ'), 'cafe')
  assert.equal(clock(3601), '1:00:01')
})

test('links from other hosts and unsupported input are rejected', () => {
  for (const text of [
    'http://youtube.com.example.org/',
    'javascript:alert(1)',
    'https://user@x.com',
    'file:///etc/hosts',
  ]) {
    assert.equal(link(text, ''), undefined)
  }
  assert.throws(() => parseLibrary('a,b\n1,2'))
  assert.equal(link('https://www.instagram.com/p/abc/?igsh=test', '')?.source, 'instagram')
})

test('WhatsApp import keeps multiline messages, accents and original date order', () => {
  const data = parseChat('[1/2/24, 10:30:12 AM] A: Uno\nDos\n2/2/24, 08:30 - B: Té', 'Chat.txt')
  assert.equal(data.messages.length, 2)
  assert.equal(data.messages[0].text, 'Uno\nDos')
  assert.equal(data.messages[1].author, 'B')
  assert.equal(data.messages[1].text, 'Té')
  assert.throws(() => parseChat('unstructured text', 'bad.txt'))
})
