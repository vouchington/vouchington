import { describe, expect, it } from 'vitest'
import { entityRelationMetadatum } from '@services/entity-relations/metadata'
import { upsertUserMuteRelations } from '@services/entity-relations/upsert-user-mutes'
import { createTestUser } from '@voucha/test-helpers'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { bookmarkBloomBatchesFromDb } from './bloom-filter-backfill.mts'

describe('bookmarkBloomBatchesFromDb', () => {
  // A lagging replica cannot be simulated, so this checks which pool each page is read from.
  it("reads every page of one user's bookmarks from the primary", async () => {
    const [user, otherUser, first, second, others] = await Promise.all(
      Array.from({ length: 5 }, () => createTestUser()),
    )
    await upsertUserMuteRelations(user.id, [first.id, second.id])
    await upsertUserMuteRelations(otherUser.id, [others.id])
    const relation = entityRelationMetadatum.find(
      item =>
        item.subject_type === 'user' && item.object_type === 'user' && item.predicate === 'mute',
    )!

    const { result, pools } = await observeTestPostgresQueryPools(
      '/* readUserBookmarkBloomKeyPage */',
      async () => {
        const batches: string[][] = []
        for await (const batch of bookmarkBloomBatchesFromDb(user.id, relation, 1))
          batches.push(batch)
        return batches
      },
    )

    expect(result).toEqual([first.id, second.id].toSorted().map(id => [`mute:${id}`]))
    // The distinct pools the pages used.
    expect(pools).toEqual(['write'])
  })
})
