import { describe, expect, it } from 'vitest'
import {
  createTestRetentionWindow,
  getTestUserRaw,
  insertOperationalLocalPostForTest,
  softDeleteUserAt,
} from '@voucha/test-helpers'
import { withCommittedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { readTestPostCreator } from '@voucha/test-helpers/publication-test-queries'
import { DELETED_USER_ID } from '@services/users/constants'
import { cleanupSoftDeletedUser } from '../cleanup-soft-deleted-user.mts'

describe('final user purge of authored posts', () => {
  it('reassigns every authored post before user deletion', async () => {
    const { postId, userId } = await withCommittedPostgresTransactionForTest(query =>
      insertOperationalLocalPostForTest(query),
    )
    const window = createTestRetentionWindow()
    await softDeleteUserAt(userId, window.firstEligibleDate)

    let deleted = 0
    for (let page = 0; page < 16; page++) {
      const result = await cleanupSoftDeletedUser(userId, window.upperBoundDate, undefined, 1)
      deleted = result.deleted
      if (!result.hasMore) break
    }
    expect(deleted).toBe(1)
    expect(await getTestUserRaw(userId)).toBeNull()
    expect(await readTestPostCreator(postId)).toBe(DELETED_USER_ID)
  })
})
