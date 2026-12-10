import { randomInt, randomUUID } from 'node:crypto'
import {
  createTestUser,
  insertTestCommunity,
  insertTestPost,
  insertTestPostClearanceChange,
  insertTestTopic,
} from '@voucha/test-helpers'
import { insertTestCommunityPostReview } from '@voucha/test-helpers/entities/community-post-reviews'
import {
  insertCommunityReviewChangesForRetention,
  insertPostRevisionsForRetention,
  insertTopicRevisionsForRetention,
} from '@voucha/test-helpers/content-history-retention'
import { v7 as uuidv7 } from 'uuid'
import {
  readRemainingHistoryIds,
  reserveHistoryRetentionFixtureIds,
} from '@voucha/test-helpers/history-retention-reads'
import { readTestFeedbackClearanceChange } from '@voucha/test-helpers/entities/moderation-retention'
import { runRetentionWithPendingHoldForTest } from '@voucha/test-helpers/preservation-hold-retention-race'
import { describe, expect, it } from 'vitest'
import { recordModerationTrainingFeedback } from '../../moderation-training/feedback.mts'
import { runDataRetentionCleanup } from '../cleanup.mts'

type ContentHistoryKind =
  | 'post_revisions'
  | 'topic_revisions'
  | 'post_clearance_changes'
  | 'community_post_review_changes'

function contentRetentionWindow(years: number) {
  const year = randomInt(3000, 9000)
  const now = new Date(Date.UTC(year, 4, 19))
  const cutoff = new Date(Date.UTC(year - years, 4, 19))
  return {
    now,
    cutoff,
    lowerBoundDate: new Date(cutoff.getTime() - 1),
    upperBoundDate: new Date(cutoff.getTime() + 1),
  }
}

function runContentRetention(
  kind: ContentHistoryKind,
  window: ReturnType<typeof contentRetentionWindow>,
) {
  return runDataRetentionCleanup(
    { batchSize: 1, maxBatches: 3 },
    { families: ['histories'], histories: { kinds: [kind], ...window } },
  )
}

function ownedPost(userId: string) {
  return insertTestPost({
    title: 'Content retention test',
    slug: `content-retention-${randomUUID()}`,
    markdown: 'Test content history.',
    createdById: userId,
  })
}

describe('content history retention', () => {
  it.each([
    ['post_revisions', 6],
    ['topic_revisions', 1],
  ] as const)('retires %s at its %i-year cutoff', async (kind, years) => {
    const ownedIds = await reserveHistoryRetentionFixtureIds(kind)
    const window = contentRetentionWindow(years)
    const user = await createTestUser()
    const expired = uuidv7({ msecs: window.lowerBoundDate.getTime() })
    const current = uuidv7({ msecs: window.cutoff.getTime() })
    ownedIds.push(expired, current)
    if (kind === 'post_revisions') {
      const postId = await ownedPost(user.id)
      await insertPostRevisionsForRetention(postId, ownedIds)
    } else {
      const suffix = randomUUID()
      const topicId = await insertTestTopic({
        name: `Revision retention test ${suffix}`,
        slug: `revision-retention-${suffix}`,
        createdById: user.id,
      })
      await insertTopicRevisionsForRetention(topicId, ownedIds)
    }

    expect((await runContentRetention(kind, window)).histories[kind].changed).toBe(1)
    expect(await readRemainingHistoryIds(kind, ownedIds)).toEqual([current])
  })

  it('retires community review changes but preserves an author whose hold wins the fence', async () => {
    const kind = 'community_post_review_changes'
    const ownedIds = await reserveHistoryRetentionFixtureIds(kind)
    const window = contentRetentionWindow(6)
    const [author, heldAuthor, staff] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser({ administrator: true }),
    ])
    const community = await insertTestCommunity({ createdById: staff.id })
    const [postId, heldPostId] = await Promise.all([ownedPost(author.id), ownedPost(heldAuthor.id)])
    await Promise.all([
      insertTestCommunityPostReview({ communityId: community.id, postId }),
      insertTestCommunityPostReview({ communityId: community.id, postId: heldPostId }),
    ])
    const expired = uuidv7({ msecs: window.lowerBoundDate.getTime() })
    const held = uuidv7({ msecs: window.lowerBoundDate.getTime() })
    const current = uuidv7({ msecs: window.cutoff.getTime() })
    ownedIds.push(expired, held, current)
    await Promise.all([
      insertCommunityReviewChangesForRetention(community.id, postId, [expired, current]),
      insertCommunityReviewChangesForRetention(community.id, heldPostId, [held]),
    ])

    await runRetentionWithPendingHoldForTest(
      staff,
      heldAuthor.id,
      'deleteExpiredCommunityPostReviewChanges',
      held,
      () => runContentRetention(kind, window),
    )

    expect(await readRemainingHistoryIds(kind, ownedIds)).toEqual([held, current])
  })

  it('retires clearance changes at the 72-month boundary and clears only expired feedback pointers', async () => {
    const kind = 'post_clearance_changes'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    const window = contentRetentionWindow(6)
    const { cutoff, lowerBoundDate: older } = window
    const [author, heldAuthor, staff] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser({ administrator: true }),
    ])
    const [postId, heldPostId] = await Promise.all([ownedPost(author.id), ownedPost(heldAuthor.id)])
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
      () => runContentRetention(kind, window),
    )

    expect(await readRemainingHistoryIds(kind, ids)).toEqual([held.id, current.id])
    expect(await readTestFeedbackClearanceChange(feedback.id)).toEqual({
      post_clearance_change_id: null,
    })
  })
})
