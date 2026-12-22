import { test } from 'node:test'
import assert from 'node:assert/strict'
import { editGroup, linkPerson, peopleFor, separate } from '../src/people.ts'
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

test('edit one account in place, keep the primary chat, and never steal another profile', () => {
  const other = linkPerson([], { whatsapp: 'Other', instagramHandle: 'taken' })
  const groups = linkPerson(other, {
    whatsapp: 'Friend',
    instagram: 'Old title',
    instagramHandle: 'old',
  })
  const original = structuredClone(groups)
  const [person] = groups
  const fixed = editGroup(groups, person, {
    type: 'instagram',
    replace: person[1].id,
    value: 'New title',
  })
  assert.equal(fixed[0][1].id, 'dm/instagram/New title')
  assert.deepEqual(fixed[0][0], person[0])
  assert.deepEqual(fixed[1], other[0])
  const withURL = editGroup(fixed, fixed[0], {
    type: 'instagramHandle',
    replace: person[2].id,
    value: 'https://www.instagram.com/new.name/?igsh=unused',
  })
  assert.equal(withURL[0][2].name, '@new.name')
  assert.throws(
    () =>
      editGroup(groups, person, {
        type: 'instagramHandle',
        replace: person[2].id,
        value: '@TAKEN',
      }),
    /another person/,
  )
  assert.throws(
    () => editGroup(groups, person, { type: 'instagram', value: 'Third title' }),
    /already linked/,
  )
  assert.throws(() => editGroup(fixed, person, { type: 'xHandle', value: 'new' }), /another tab/)
  assert.throws(
    () => editGroup(groups, person, { type: 'xHandle', value: 'https://x.com/author/status/123' }),
    /username/,
  )
  assert.deepEqual(groups, original)
})

test('select a real X thread separately from a handle and preserve local profile preferences', () => {
  const groups = linkPerson([], { whatsapp: 'Friend', instagram: 'Name' })
  const x = { site: 'x', dm: true, name: 'Chat', id: 'dm/x//i/chat/1-2' } as const
  const linked = editGroup(groups, groups[0], { type: 'xHandle', value: 'https://x.com/account' })
  assert.equal(linked[0][2].dm, undefined)
  assert.throws(() => editGroup(linked, linked[0], { type: 'x', value: x.id }), /visible/)
  const all = editGroup(linked, linked[0], { type: 'x', value: x.id }, [x])
  const saved = editGroup(all, all[0], { alias: 'Local name', replyVia: 'x' })
  const [person] = peopleFor(toLibrary([]), saved, [])
  assert.equal(person.name, 'Local name')
  assert.equal(person.accounts[0].name, 'Friend')
  const [chat] = conversations(
    [{ site: 'whatsapp', name: 'Friend', time: '', unread: false, preview: '' }],
    saved,
  )
  assert.equal(chat.name, person.name)
  assert.equal(chat.accounts[0].replyVia, 'x')
  const split = separate(saved, saved[0][0].id)
  assert.equal(split[0][0].alias, 'Local name')
  assert.equal(separate(split, x.id)[0][0].replyVia, undefined)
})
