import { describe, expect, it, vi } from 'vitest'
import { createRandomString, insertLanguageDetectionUserForTest } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { withTrackedPostgresCheckouts } from '@voucha/test-helpers/postgres-checkouts'
import { invalidate } from '@services/entity-cache/invalidate'
import { languageDetectionWorkConfig } from '@services/language-detection/work-limits'
import { processLanguageDetectionBackfill } from './processors.mts'

describe('language backfill connections', () => {
  it('holds no connection while it finishes a batch or saves progress', async () => {
    const random = createRandomString(10)
    const ids: string[] = []
    for (const index of [0, 1, 2, 3, 4]) {
      ids.push(
        await insertLanguageDetectionUserForTest({
          username: `language-conn-${random}-${index}`,
          markdown: 'This profile contains English sentences for a language detection pass.',
        }),
      )
    }
    const restore = overrideDynamicConfigFieldsForTest(languageDetectionWorkConfig, {
      backfill_batch_size: 2,
    })
    try {
      await withTrackedPostgresCheckouts(async checkouts => {
        const heldAtInvalidate: number[] = []
        const heldAtSave: number[] = []
        const invalidated: unknown[][] = []
        const invalidateUsers = invalidate.users
        // Cache invalidation is each batch's last step, after its results are saved.
        const spy = vi
          .spyOn(invalidate, 'users')
          .mockImplementation((...userIds: Parameters<typeof invalidateUsers>) => {
            heldAtInvalidate.push(checkouts.held())
            invalidated.push(userIds)
            return invalidateUsers(...userIds)
          })
        try {
          await expect(
            processLanguageDetectionBackfill('backfill_users', ids, undefined, async () => {
              heldAtSave.push(checkouts.held())
            }),
          ).resolves.toEqual({ updated: 5, hasMore: false })
        } finally {
          spy.mockRestore()
        }
        expect(invalidated.map(batch => batch.length)).toEqual([2, 2, 1])
        expect(invalidated.flat()).toEqual(expect.arrayContaining(ids))
        expect(invalidated.flat()).toHaveLength(ids.length)
        expect(heldAtInvalidate).toEqual([0, 0, 0])
        // The sweep marker, then one save per batch.
        expect(heldAtSave).toEqual([0, 0, 0, 0])
        expect(checkouts.total()).toBeGreaterThan(0)
      })
    } finally {
      restore()
    }
  })
})
