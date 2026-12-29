import { describe, expect, it } from 'vitest'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { primaryCacheValkeyClient } from '@data-stores/valkey/clients'
import { beginTransaction, createTestUser, insertTestCommunity } from '@voucha/test-helpers'
import { insertApprovedCommunityMember } from '../insert-approved.mts'
import { getMyCommunityMemberships } from '../list-mine.mts'
import { listUserMemberCommunities } from '../member-communities.mts'

// Seed an owned cache key to make the invalidation assertion deterministic: read-through fills
// are intentionally asynchronous and cannot be assumed to finish when the reader returns.
const cache = new ValkeyCache({
  adminClearExclusion: 'Test probe only',
  prefix: 'community-memberships-by-user',
  ttlSeconds: 60,
  client: primaryCacheValkeyClient,
})

describe('membership cache transaction settlement', () => {
  it('clears the cached self list after commit and leaves it unchanged on rollback', async () => {
    const user = await createTestUser()
    const owner = await createTestUser()
    const committed = await insertTestCommunity({ createdById: owner.id })
    const rolledBack = await insertTestCommunity({ createdById: owner.id })
    await cache.set(user.id, [])
    expect((await getMyCommunityMemberships(user.id)).results).toEqual([])

    await using first = await beginTransaction()
    await insertApprovedCommunityMember(committed.id, user.id, owner.id, { query: first })
    expect(
      (await getMyCommunityMemberships(user.id, {}, { query: first })).results.map(
        row => row.community_id,
      ),
    ).toContain(committed.id)
    expect((await getMyCommunityMemberships(user.id)).results).toEqual([])
    await first.commit()
    const afterCommit = await getMyCommunityMemberships(user.id)
    expect(afterCommit.results.map(row => row.community_id)).toEqual([committed.id])
    expect(afterCommit.results[0]!.created_at).toBeInstanceOf(Date)

    await cache.set(user.id, afterCommit.results)
    await using second = await beginTransaction()
    await insertApprovedCommunityMember(rolledBack.id, user.id, owner.id, { query: second })
    expect(
      (await getMyCommunityMemberships(user.id, {}, { query: second })).results.map(
        row => row.community_id,
      ),
    ).toContain(rolledBack.id)
    await second.rollback()
    expect((await getMyCommunityMemberships(user.id)).results.map(row => row.community_id)).toEqual(
      [committed.id],
    )
    await cache.delete(user.id)
  })

  it('keeps profile memberships live when a cached self list misses a new join', async () => {
    const user = await createTestUser()
    const owner = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    await insertApprovedCommunityMember(community.id, user.id, owner.id, {})
    // Preserve an owned stale entry, as a failed post-commit invalidation would.
    await cache.set(user.id, [])
    try {
      expect((await getMyCommunityMemberships(user.id)).results).toEqual([])
      const profile = await listUserMemberCommunities(user.id, user)
      expect(profile.results.map(member => member.community_id)).toEqual([community.id])
    } finally {
      await cache.delete(user.id)
    }
  })

  it('returns only declared CommunityMember keys from a cached entry with extra fields', async () => {
    const user = await createTestUser()
    const owner = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    await insertApprovedCommunityMember(community.id, user.id, owner.id, {})
    const fresh = await getMyCommunityMemberships(user.id)
    const base = fresh.results[0]!
    const now = new Date().toISOString()
    await cache.set(user.id, [
      {
        ...base,
        should_suppress_community_digests_while_on_vacation: true,
        suspected_ban_evader_at: now,
        suspected_ban_evader_source_user_id: owner.id,
        suspected_ban_evader_score: 0.9,
        suspected_ban_evader_dismissed_at: now,
        suspected_ban_evader_dismissed_by_id: owner.id,
      },
    ])
    try {
      const cached = await getMyCommunityMemberships(user.id)
      expect(Object.keys(cached.results[0]!).toSorted()).toEqual([
        'approved_by_id',
        'community_id',
        'created_at',
        'id',
        'removed_at',
        'removed_by_id',
        'role',
        'updated_at',
        'user_id',
      ])
    } finally {
      await cache.delete(user.id)
    }
  })
})
