import { duringOpenCopyrightPartyAdmission } from '@voucha/test-helpers/services/copyright-notices/open-party-admission'
import { createTestRetentionWindow, createTestUser, softDeleteUserAt } from '@voucha/test-helpers'
import { readTestRetainedUserLegalClocks } from '@voucha/test-helpers/entities/retained-user-legal-clocks'
import { createRetentionMinimalCase } from '@voucha/test-helpers/services/copyright-notices/retention-minimal-case'
import { readCopyrightCasePurgeFixtureAccountClock } from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import { describe, expect, it } from 'vitest'
import { purgeCopyrightCase } from '../../copyright-notices/retention-case-purge-page.mts'
import { cleanupSoftDeletedUser } from '../cleanup-soft-deleted-user.mts'

describe('final purge and a concurrently admitted copyright party', () => {
  it('checks an account purge clock even when the party was still being admitted', async () => {
    const window = createTestRetentionWindow()
    const [user, entry] = await Promise.all([createTestUser(), createRetentionMinimalCase()])
    await softDeleteUserAt(user.id, window.firstEligibleDate)

    // The admission has inserted its party but not committed when the purge's DELETE takes its snapshot.
    await expect(
      duringOpenCopyrightPartyAdmission(entry.noticeId, user.id, () =>
        cleanupSoftDeletedUser(user.id, window.upperBoundDate),
      ),
    ).resolves.toEqual({ deleted: 1, hasMore: false })

    const purgedAt = (await readTestRetainedUserLegalClocks(user.id))?.purged_at
    expect(purgedAt).toBeInstanceOf(Date)
    await expect(purgeCopyrightCase(entry.noticeId, window.upperBoundDate)).resolves.toBe(false)
    const after = await readCopyrightCasePurgeFixtureAccountClock(user.id)
    expect(after.noticeClock!.getTime()).toBeGreaterThanOrEqual(purgedAt!.getTime())
  })
})
