import { describe, expect, it } from 'vitest'
import {
  beginTransaction,
  createTestExpiryWindow,
  insertOperationalLocalPostForTest,
  insertOperationalRemoteActorForTest,
  insertOperationalRemoteFollowForTest,
  insertOperationalUndoneFollowCycleForTest,
  operationalFollowCycleExistsForTest,
  operationalRowExistsForTest,
  readOperationalRemoteIdentityForTest,
  reinsertOperationalRemoteActorCacheForTest,
  resetOperationalRetentionCursorForTest,
} from '@voucha/test-helpers'
import {
  markRemoteFollowUndone,
  reserveRemoteFollowCycle,
} from '../../ap-inbox-activities/follow-cycles.mts'
import { cleanupOperationalTombstonesForTest } from '@voucha/test-helpers/operational-retention-scopes'

const DAY_MS = 24 * 60 * 60 * 1_000

describe('ActivityPub operational retention', () => {
  it('pages past protected actor cache before evicting stale cache and retaining Follow identity', async () => {
    const window = createTestExpiryWindow()
    await using query = await beginTransaction()
    await resetOperationalRetentionCursorForTest(query, 'remote_actors')
    const { userId } = await insertOperationalLocalPostForTest(query)
    const followed = await insertOperationalRemoteActorForTest(query, window.firstEligibleDate)
    const stale = await insertOperationalRemoteActorForTest(query, window.secondEligibleDate)
    const recent = await insertOperationalRemoteActorForTest(query, window.afterUpperBoundDate)
    const oldFollowActivity = await insertOperationalUndoneFollowCycleForTest(
      query,
      stale.id,
      userId,
    )
    await insertOperationalRemoteFollowForTest(query, followed.id, userId)

    const options = {
      batchSize: 1,
      now: new Date(window.upperBoundDate.getTime() + 90 * DAY_MS),
      ids: [followed.id, stale.id, recent.id],
      borrowedQuery: query,
    }
    expect(
      await cleanupOperationalTombstonesForTest('remote_actors', {
        ...options,
        maxBatches: 1,
      }),
    ).toMatchObject({
      deleted: 0,
      hasMore: true,
      continuation: { id: followed.id },
    })
    expect(
      await cleanupOperationalTombstonesForTest('remote_actors', {
        ...options,
        maxBatches: 3,
      }),
    ).toMatchObject({ deleted: 1, hasMore: false })
    expect(await operationalRowExistsForTest(query, 'remote_actors', stale.id)).toBe(false)
    expect(await readOperationalRemoteIdentityForTest(query, stale.actorUri)).toBe(stale.id)
    expect(await operationalFollowCycleExistsForTest(query, oldFollowActivity)).toBe(true)
    const unverifiedFollow = `${stale.actorUri}/follows/unverified`
    expect(
      await markRemoteFollowUndone(
        unverifiedFollow,
        { id: stale.id, actor_uri: stale.actorUri },
        userId,
        { query },
      ),
    ).toBeNull()
    expect(await operationalFollowCycleExistsForTest(query, unverifiedFollow)).toBe(false)
    await reinsertOperationalRemoteActorCacheForTest(query, stale.id, stale.actorUri)
    expect(
      await reserveRemoteFollowCycle(oldFollowActivity, stale.id, userId, { query }),
    ).toMatchObject({ isNew: false, isUndone: true })
    await expect(
      reserveRemoteFollowCycle(oldFollowActivity, followed.id, userId, { query }),
    ).rejects.toThrow(/another actor or target/)
    const { userId: otherUserId } = await insertOperationalLocalPostForTest(query)
    await expect(
      reserveRemoteFollowCycle(oldFollowActivity, stale.id, otherUserId, { query }),
    ).rejects.toThrow(/another actor or target/)
    for (const actor of [followed, recent]) {
      expect(await operationalRowExistsForTest(query, 'remote_actors', actor.id)).toBe(true)
    }
  })
})
