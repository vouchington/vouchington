import { randomInt } from 'node:crypto'
import { verifyCopyrightCaseChildPage } from '@services/copyright-notices/retention-case-purge-children'
import { COPYRIGHT_CASE_PURGE_PHASES } from '@services/copyright-notices/retention-case-purge-order'
import { beginTransaction, createTestUser } from '@voucha/test-helpers'
import { createCopyrightDisputeFixture } from '@voucha/test-helpers/copyright-dispute-retention-fixture'
import { readCopyrightNoticeTargetIds } from '@voucha/test-helpers/data-stores/psql/copyright-notice-reads'
import { insertAssessedCopyrightLegalHold } from '@voucha/test-helpers/data-stores/psql/copyright-review-target'
import { describe, expect, it } from 'vitest'
import {
  reserveHistoryRetentionFixtureIds,
  readRemainingHistoryIds,
} from '@voucha/test-helpers/history-retention-reads'
import { runDataRetentionCleanup } from '../cleanup.mts'

describe('copyright court hold retention', () => {
  it.each([
    { qualifying: true, resolved: false, blocked: true },
    { qualifying: false, resolved: false, blocked: false },
    { qualifying: true, resolved: true, blocked: false },
  ])(
    'case purge and dispute sweep agree for qualifying=$qualifying, resolved=$resolved',
    async ({ qualifying, resolved, blocked }) => {
      const kind = 'review_dispute_lifecycle_changes'
      const ids = await reserveHistoryRetentionFixtureIds(kind)
      const year = randomInt(3000, 9000)
      const lowerBoundDate = new Date(Date.UTC(year - 3, 6, 14))
      const upperBoundDate = new Date(lowerBoundDate.getTime() + 1)
      const now = new Date(Date.UTC(year, 6, 15))
      const { noticeId, historyId } = await createCopyrightDisputeFixture(lowerBoundDate)
      ids.push(historyId)
      const actor = await createTestUser({ administrator: true })
      const [targetId] = await readCopyrightNoticeTargetIds(noticeId!)
      await insertAssessedCopyrightLegalHold({
        noticeId: noticeId!,
        targetId: targetId!,
        actorUserId: actor.id,
        receivedAt: new Date(),
        qualifying,
        resolved,
      })

      await using query = await beginTransaction()
      const phase = COPYRIGHT_CASE_PURGE_PHASES.findIndex(
        ([table]) => table === 'copyright_notice_legal_hold_assessments',
      )
      const page = await verifyCopyrightCaseChildPage(query, noticeId!, phase, undefined, 2)
      expect(page).toMatchObject({ processed: 1, blocked })
      await query.rollback()
      const sweep = await runDataRetentionCleanup(
        { batchSize: 2, maxBatches: 1 },
        {
          families: ['histories'],
          histories: { kinds: [kind], now, lowerBoundDate, upperBoundDate },
        },
      )
      expect(sweep.histories[kind].scanned).toBe(1)
      expect(await readRemainingHistoryIds(kind, ids)).toEqual(blocked ? [historyId] : [])
    },
  )
})
