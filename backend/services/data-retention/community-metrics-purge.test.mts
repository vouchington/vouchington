import { describe, expect, it } from 'vitest'
import { fillValkeyCache } from '@voucha/test-helpers/valkey-cache-fill'
import { caches } from '@services/entity-cache/caches'
import { getCommunityMetricsCached } from '@services/communities/metrics-cached'
import { deleteUserSubjectRelationRows } from '@services/users/delete-phase-transaction'
import {
  createTestUser,
  createTestUserDirect,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { insertTestProxyFollowCommunity } from '@voucha/test-helpers/entities/community-list-items'
import { withCommittedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { cleanupUserCommunityMemberships } from './cleanup-user-cascade-rows.mts'

/** Fills the entry, and proves it: the next read issues no statement. */
async function primeCache(communityId: string) {
  await fillValkeyCache(caches.community_metrics, communityId, () =>
    getCommunityMetricsCached(communityId),
  )
  expect(await captureScopedTestQueries(() => getCommunityMetricsCached(communityId))).toEqual([])
}

const read = async (communityId: string) => {
  const metrics = await getCommunityMetricsCached(communityId)
  return metrics!
}

describe('community metrics after an account purge', () => {
  it('drops the purged membership on the next read', async () => {
    const owner = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    await primeCache(community.id)

    await withCommittedPostgresTransactionForTest(query =>
      cleanupUserCommunityMemberships(query, owner.id, 10),
    )

    expect((await read(community.id)).member_count).toBe(0)
  })

  it('drops the purged proxy follow on the next read', async () => {
    const [owner, subscriber] = await Promise.all([createTestUser(), createTestUserDirect()])
    const community = await insertTestCommunity({ createdById: owner.id })
    await insertTestProxyFollowCommunity(subscriber.id, community.id)
    await primeCache(community.id)
    const table = 'relation__user__proxy_follow__community'

    await withCommittedPostgresTransactionForTest(query =>
      deleteUserSubjectRelationRows(query, table, new Set([table]), subscriber.id, 10),
    )

    expect((await read(community.id)).proxy_follow_count).toBe(0)
  })
})
