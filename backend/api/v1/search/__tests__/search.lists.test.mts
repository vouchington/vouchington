import { beforeAll, describe, expect, it } from 'vitest'
import type { PrivateUser } from '@services/users/types'
import {
  blockUser,
  createRandomString,
  createTestUser,
  muteUser,
  softDeleteUser,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { insertTestList } from '@voucha/test-helpers/entities/lists'
import { suspendUserForTest } from '@voucha/test-helpers/entities/suspend-user-for-test'

describe('GET /api/v1/search lists', () => {
  let viewer: PrivateUser
  let owner: PrivateUser

  beforeAll(async () => {
    ;[viewer, owner] = await Promise.all([createTestUser(), createTestUser()])
  })

  const newWord = () => createRandomString(12).toLowerCase()

  async function searchLists(q: string, as: PrivateUser | null) {
    const request = createRequest()
    if (as) await request.authenticateAs(as)
    const { body } = await request
      .get('/api/v1/search')
      .query({ q, group: 'lists', limit: 10 })
      .expect(200)
    return body.lists
  }

  it('finds only public lists, by any part of the name and without signing in', async () => {
    const word = newWord()
    const [found] = await Promise.all([
      insertTestList({ ownerUserId: owner.id, name: `Best ${word} Cards`, visibility: 'public' }),
      insertTestList({ ownerUserId: owner.id, name: `${word} unlisted`, visibility: 'unlisted' }),
      insertTestList({ ownerUserId: owner.id, name: `${word} private`, visibility: 'private' }),
    ])
    const expected = [{ id: found.id, name: `Best ${word} Cards` }]

    expect(await searchLists(word.toUpperCase(), null)).toEqual(expected)
    // The owner reads their other lists on their own pages.
    expect(await searchLists(word, owner)).toEqual(expected)
  })

  it('puts the closest name first, then the newest list', async () => {
    const word = newWord()
    const add = (name: string) =>
      insertTestList({ ownerUserId: owner.id, name, visibility: 'public' })
    const [exact, older] = await Promise.all([add(word), add(`${word} a`)])
    // Written last, so a newest-first order would put them ahead of the exact name.
    const newer = await add(`${word} b`)
    const longest = await add(`${word} and more`)

    const lists = await searchLists(word, null)
    expect(lists.map((list: { id: string }) => list.id)).toEqual([
      exact.id,
      newer.id,
      older.id,
      longest.id,
    ])
  })

  it('leaves out lists of people the viewer blocked or muted, but keeps them for others', async () => {
    const word = newWord()
    const [blocked, muted] = await Promise.all([createTestUser(), createTestUser()])
    const lists = await Promise.all(
      [blocked, muted, owner].map(({ id }) =>
        insertTestList({ ownerUserId: id, name: word, visibility: 'public' }),
      ),
    )
    await Promise.all([blockUser(viewer, blocked), muteUser(viewer, muted)])
    const ids = async (as: PrivateUser | null) =>
      (await searchLists(word, as)).map((list: { id: string }) => list.id).toSorted()

    expect(await ids(viewer)).toEqual([lists[2]!.id])
    expect(await ids(null)).toEqual(lists.map(list => list.id).toSorted())
  })

  it('leaves out lists of suspended and deleted owners', async () => {
    const word = newWord()
    const [suspended, deleted] = await Promise.all([createTestUser(), createTestUser()])
    const [, , visible] = await Promise.all(
      [suspended, deleted, owner].map(({ id }) =>
        insertTestList({ ownerUserId: id, name: word, visibility: 'public' }),
      ),
    )
    await Promise.all([suspendUserForTest(suspended.id), softDeleteUser(deleted.id)])

    expect(await searchLists(word, null)).toEqual([{ id: visible!.id, name: word }])
  })

  it('reads LIKE wildcards literally and matches a two-letter word prefix', async () => {
    const word = newWord()
    const [list] = await Promise.all([
      insertTestList({ ownerUserId: owner.id, name: `${word}%_x`, visibility: 'public' }),
      insertTestList({ ownerUserId: owner.id, name: `${word}abx`, visibility: 'public' }),
    ])

    expect(await searchLists(`${word}%_x`, null)).toEqual([{ id: list.id, name: `${word}%_x` }])
    expect(await searchLists(word.slice(0, 2), null)).toContainEqual({
      id: list.id,
      name: `${word}%_x`,
    })
  })

  it('finds a name by its symbols only when the name index can narrow the search', async () => {
    const word = newWord()
    const name = `${word} c++ ...`
    const list = await insertTestList({ ownerUserId: owner.id, name, visibility: 'public' })
    const ids = async (q: string) =>
      (await searchLists(q, null)).map((found: { id: string }) => found.id)

    expect(await ids(`${word.slice(0, 2)} c++`)).toEqual([list.id])
    // The initial c supplies a padded trigram. Punctuation alone does not.
    expect(await ids('c++')).toContain(list.id)
    expect(await ids('...')).toEqual([])
  })
})
