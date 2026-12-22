import { test } from 'node:test'
import assert from 'node:assert/strict'
import { linkPerson, peopleFor } from '../src/people.ts'
import { conversations } from '../src/conversations.ts'
import { toLibrary } from '../src/live.ts'
test('link exact chat names with a profile even when one chat is outside the visible list', () => {
  const first = linkPerson([], {
    whatsapp: 'Friend',
    instagram: 'Full Name',
    instagramHandle: '@friend',
  })
  const groups = linkPerson(first, {
    whatsapp: 'Buddy',
    instagram: 'Other',
    instagramHandle: 'buddy',
  })
  assert.equal(groups.length, 2)
  const lib = toLibrary([{ url: 'post', title: 'Post', source: 'instagram', author: '@friend' }])
  const person = peopleFor(lib, groups, []).find((p) => p.name === 'Friend')!
  assert.equal(person.items.length, 1)
  const meta = { time: '', unread: false, preview: '' }
  const chats = conversations(
    [
      { site: 'whatsapp', name: 'Friend', ...meta },
      { site: 'instagram', name: 'Full Name', ...meta },
      { site: 'whatsapp', name: 'Buddy', ...meta },
    ],
    groups,
  )
  assert.equal(chats.length, 2)
  assert.equal(chats[0].rows.length, 2)
  assert.equal(chats[0].name, 'Friend')
  assert.equal(linkPerson(groups, { whatsapp: 'Friend', instagram: 'Full Name' })[0].length, 3)
  assert.throws(() => linkPerson(groups, { whatsapp: 'Buddy', instagram: 'Full Name' }))
  assert.throws(() => linkPerson(groups, { whatsapp: 'Friend', instagram: 'Different' }))
  assert.throws(() =>
    linkPerson(groups, { whatsapp: 'Friend', instagramHandle: 'https://instagram.com/name/' }),
  )
  assert.throws(() => linkPerson(groups, { whatsapp: 'Friend' }))
  assert.throws(() =>
    linkPerson(groups, { whatsapp: 'Friend', instagram: 'Full Name' }, [first[0][0], first[0][0]]),
  )
})
