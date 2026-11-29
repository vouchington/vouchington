import { it, expect, beforeAll, describe } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityListItem,
  insertTestTopic,
  createRandomString,
} from '@voucha/test-helpers'
import { searchCommunities } from '../search.mts'
import { acquirePlatformStatsRefreshReservation } from '@voucha/test-helpers/platform-stats-refresh-reservation'
import type { PrivateUser } from '@services/users/types'

describe('searchCommunities – topicIds filter', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  it('returns only communities that have the given topic in their list items', async () => {
    const rand = createRandomString(8)

    const [communityA, communityB] = await Promise.all([
      insertTestCommunity({
        createdById: user.id,
        name: `${rand} TF-A`,
        slug: `${rand}-tf-a`,
      }),
      insertTestCommunity({
        createdById: user.id,
        name: `${rand} TF-B`,
        slug: `${rand}-tf-b`,
      }),
    ])

    const topicId = await insertTestTopic({
      name: `Topic Filter ${rand}`,
      slug: `topic-filter-${rand}`,
      createdById: user.id,
    })

    // Only add the topic to communityA
    await insertTestCommunityListItem({
      communityId: communityA.id,
      itemType: 'topic',
      entityId: topicId,
    })

    const result = await searchCommunities({ topicIds: [topicId] })
    const ids = result.results.map(r => r.id)

    expect(ids).toContain(communityA.id)
    expect(ids).not.toContain(communityB.id)
  })

  it('requires each distinct topic when several are requested', async () => {
    const rand = createRandomString(8)
    const [both, partial] = await Promise.all([
      insertTestCommunity({ createdById: user.id, name: `${rand} Both`, slug: `${rand}-both` }),
      insertTestCommunity({
        createdById: user.id,
        name: `${rand} Partial`,
        slug: `${rand}-partial`,
      }),
    ])
    const [first, second] = await Promise.all([
      insertTestTopic({ name: `First ${rand}`, slug: `first-${rand}`, createdById: user.id }),
      insertTestTopic({ name: `Second ${rand}`, slug: `second-${rand}`, createdById: user.id }),
    ])
    await Promise.all([
      insertTestCommunityListItem({ communityId: both.id, itemType: 'topic', entityId: first }),
      insertTestCommunityListItem({ communityId: both.id, itemType: 'topic', entityId: second }),
      insertTestCommunityListItem({ communityId: partial.id, itemType: 'topic', entityId: first }),
    ])

    const result = await searchCommunities({ topicIds: [first, second, first], search: rand })
    expect(result.results.map(row => row.id)).toEqual([both.id])
  })

  it.each(['members', 'virtual_subscriptions'] as const)(
    'paginates newly created topic matches at zero rank for %s',
    async sort => {
      const reservation = await acquirePlatformStatsRefreshReservation()
      try {
        const rand = createRandomString(8)

        const [communityC, communityD] = await Promise.all([
          insertTestCommunity({
            createdById: user.id,
            name: `${rand} TF-C`,
            slug: `${rand}-tf-c`,
          }),
          insertTestCommunity({
            createdById: user.id,
            name: `${rand} TF-D`,
            slug: `${rand}-tf-d`,
          }),
        ])

        const topicId = await insertTestTopic({
          name: `Topic Filter Sort ${rand}`,
          slug: `topic-filter-sort-${rand}`,
          createdById: user.id,
        })

        await Promise.all([
          insertTestCommunityListItem({
            communityId: communityC.id,
            itemType: 'topic',
            entityId: topicId,
          }),
          insertTestCommunityListItem({
            communityId: communityD.id,
            itemType: 'topic',
            entityId: topicId,
          }),
        ])

        const options = { topicIds: [topicId], sort, limit: 1 }
        const first = await searchCommunities(options)
        expect(first.page_info.has_next_page).toBe(true)
        const second = await searchCommunities({ ...options, after: first.page_info.end_cursor! })
        expect([...first.results, ...second.results].map(row => row.id)).toEqual(
          [communityC.id, communityD.id].toSorted().toReversed(),
        )
        expect(second.page_info.has_next_page).toBe(false)
        expect(first.community_metrics[first.results[0]!.id]).toMatchObject({
          member_count: 0,
          virtual_subscription_count: 0,
        })
      } finally {
        await reservation.release()
      }
    },
  )

  it('returns no results when no community has the topic', async () => {
    const rand = createRandomString(8)

    const unrelatedTopic = await insertTestTopic({
      name: `Unrelated Topic ${rand}`,
      slug: `unrelated-topic-${rand}`,
      createdById: user.id,
    })

    const result = await searchCommunities({ topicIds: [unrelatedTopic], search: rand })
    expect(result.results).toHaveLength(0)
  })
})
