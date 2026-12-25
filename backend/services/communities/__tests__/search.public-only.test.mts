import {
  createRandomString,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { describe, expect, it } from 'vitest'
import { searchCommunities } from '../search.mts'

describe('community search for public communities only', () => {
  it.each(['member', 'administrator'] as const)(
    'fills a page of public communities for a %s who can see private ones',
    async role => {
      const rand = createRandomString(8)
      const user = await createTestUser()
      const viewer = await createTestUser({ administrator: role === 'administrator' })
      const seed = (name: string, visibility: 'public' | 'private') =>
        insertTestCommunity({
          createdById: user.id,
          name: `${rand} ${name}`,
          slug: `${rand}-po-${name}`,
          visibility,
        })
      // By name, the private ones come first and would take the whole page.
      const hidden = await Promise.all([seed('a', 'private'), seed('b', 'private')])
      const [first, second] = await Promise.all([seed('c', 'public'), seed('d', 'public')])
      for (const { id } of hidden)
        await insertTestCommunityMember({ communityId: id, userId: viewer.id })

      const search = { currentUser: viewer, search: rand, limit: 2 }
      const all = await searchCommunities(search)
      expect(all.results.map(r => r.id)).toEqual(hidden.map(({ id }) => id))
      const { results } = await searchCommunities({ ...search, publicOnly: true })
      expect(results.map(r => r.id)).toEqual([first.id, second.id])
    },
  )
})
