import { randomInt, randomUUID } from 'node:crypto'
import { createTestUser, insertTestPost, insertTestPostClearanceChange } from '@voucha/test-helpers'
import {
  readRemainingHistoryIds,
  reserveHistoryRetentionFixtureIds,
} from '@voucha/test-helpers/history-retention-reads'
import { readTestFeedbackClearanceChange } from '@voucha/test-helpers/entities/moderation-retention'
import { runRetentionWithPendingHoldForTest } from '@voucha/test-helpers/preservation-hold-retention-race'
import { describe, expect, it } from 'vitest'
import { recordModerationTrainingFeedback } from '../../moderation-training/feedback.mts'
import { runDataRetentionCleanup } from '../cleanup.mts'

describe('content history retention', () => {
  it('retires clearance changes at the 72-month boundary and clears only expired feedback pointers', async () => {
    const kind = 'post_clearance_changes'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    const year = randomInt(3000, 9000)
    const now = new Date(Date.UTC(year, 4, 19))
    const cutoff = new Date(Date.UTC(year - 6, 4, 19))
    const older = new Date(cutoff.getTime() - 1)
    const [author, heldAuthor, staff] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser({ administrator: true }),
    ])
    async function post(createdById: string) {
      return insertTestPost({
        title: 'Clearance retention test',
        slug: `clearance-retention-${randomUUID()}`,
        markdown: 'Test clearance history.',
        createdById,
      })
    }
    const [postId, heldPostId] = await Promise.all([post(author.id), post(heldAuthor.id)])
    const [expired, current, held] = await Promise.all([
      insertTestPostClearanceChange({ postId, status: 'approved', occurredAt: older }),
      insertTestPostClearanceChange({ postId, status: 'approved', occurredAt: cutoff }),
      insertTestPostClearanceChange({ postId: heldPostId, status: 'approved', occurredAt: older }),
    ])
    ids.push(expired.id, current.id, held.id)
    const feedback = await recordModerationTrainingFeedback({
      trainingEvidence: 'staff_or_user',
      sourceType: 'community_review',
      eventType: 'manual_action_inferred',
      label: 'false_positive',
      humanAction: 'clearance_approved',
      postId,
      postClearanceChangeId: expired.id,
    })
    expect(await readTestFeedbackClearanceChange(feedback.id)).toEqual({
      post_clearance_change_id: expired.id,
    })

    await runRetentionWithPendingHoldForTest(
      staff,
      heldAuthor.id,
      'deleteExpiredPostClearanceChanges',
      held.id,
      () =>
        runDataRetentionCleanup(
          { batchSize: 1, maxBatches: 3 },
          {
            families: ['histories'],
            histories: {
              kinds: [kind],
              now,
              lowerBoundDate: older,
              upperBoundDate: new Date(cutoff.getTime() + 1),
            },
          },
        ),
    )

    expect(await readRemainingHistoryIds(kind, ids)).toEqual([held.id, current.id])
    expect(await readTestFeedbackClearanceChange(feedback.id)).toEqual({
      post_clearance_change_id: null,
    })
  })
})
