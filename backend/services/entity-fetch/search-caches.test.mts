import { describe, expect, it } from 'vitest'
import {
  advanceAnonymousCacheGeneration,
  getAnonymousCacheGeneration,
} from '@services/entity-cache/anonymous-cache-generation'
import { searchCommunities } from '@services/communities/search'
import { updateCommunity } from '@services/communities/update'
import type { CommunityMember } from '@services/communities/types'
import { searchCommunitiesCached } from './community-search-cache.mts'
import { getUserPrivateByAnyCached } from './get.mts'
import { createRandomString, createTestUser, insertTestCommunity } from '@voucha/test-helpers'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'

describe('anonymous community search cache', () => {
  it('reuses a search result until the legal namespace changes', async () => {
    const owner = await createTestUser()
    const suffix = createRandomString(8)
    const options = { search: suffix, limit: 10 }
    const firstCommunity = await insertTestCommunity({
      createdById: owner.id,
      name: `Cached Community ${suffix} One`,
      slug: `cached-community-${suffix}-one`,
    })
    const generation = await getAnonymousCacheGeneration()
    const first = await settleCacheFills(() => searchCommunitiesCached(options))
    expect(first.results.map(community => community.id)).toContain(firstCommunity.id)

    const secondCommunity = await insertTestCommunity({
      createdById: owner.id,
      name: `Cached Community ${suffix} Two`,
      slug: `cached-community-${suffix}-two`,
    })
    const cached = await searchCommunitiesCached(options)
    const stableGeneration = generation === (await getAnonymousCacheGeneration())
    const cachedIds = cached.results.map(community => community.id)
    expect(cachedIds).toContain(firstCommunity.id)
    expect(stableGeneration ? cachedIds : []).not.toContain(secondCommunity.id)

    await advanceAnonymousCacheGeneration()
    const refreshed = await searchCommunitiesCached(options)
    expect(refreshed.results.map(community => community.id)).toContain(secondCommunity.id)
  })
})

describe('anonymous community search hydration', () => {
  it.each(['name', 'members', 'discovery', 'virtual_subscriptions'] as const)(
    'keeps both pages and their public cursors for %s order',
    async sort => {
      const owner = await createTestUser()
      const search = createRandomString(12)
      for (const label of ['one', 'two']) {
        await insertTestCommunity({
          createdById: owner.id,
          name: `${search} ${label}`,
          slug: `${search}-${label}`,
        })
      }
      const options = { search, sort, limit: 1 }
      const first = await searchCommunitiesCached(options)
      expect(first.page_info.has_next_page).toBe(true)
      expect(first).toEqual(await searchCommunities(options))
      const continuation = { ...options, after: first.page_info.end_cursor! }
      const second = await searchCommunitiesCached(continuation)
      expect(second).toEqual(await searchCommunities(continuation))
      expect(second.results).toHaveLength(1)
      expect(second.results[0]!.id).not.toBe(first.results[0]!.id)
    },
  )

  it('returns the uncached shape, then drops a community made private after the search', async () => {
    const owner = await createTestUser()
    const suffix = createRandomString(8)
    const community = await insertTestCommunity({
      createdById: owner.id,
      name: `Hydrated Community ${suffix}`,
      slug: `hydrated-community-${suffix}`,
    })
    const options = { search: suffix, limit: 10 }

    const cached = await searchCommunitiesCached(options)
    expect(JSON.parse(JSON.stringify(cached))).toEqual(
      JSON.parse(JSON.stringify(await searchCommunities(options))),
    )
    expect(cached.results.map(result => result.id)).toEqual([community.id])

    const currentUser = await getUserPrivateByAnyCached(owner.id)
    await updateCommunity(currentUser!, community.id, { visibility: 'private' }, {
      role: 'owner',
    } as CommunityMember)

    expect((await searchCommunitiesCached(options)).results).toEqual([])
  })
})
