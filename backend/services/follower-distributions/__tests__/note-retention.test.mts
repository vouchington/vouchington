import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createOpenAIModerationResponse,
  createTestPost,
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  followUser,
} from '@voucha/test-helpers'
import { cleanupFollowerRetentionForTest } from '@voucha/test-helpers/federation-retention-scopes'
import { withCommittedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import * as provider from '@modules/openai-utils/moderate'
import { deleteNotification, listNotifications } from '@services/notifications'
import { processFollowerDistributionChunk } from '../process.mts'

function sweep(distributionId: string) {
  return withCommittedPostgresTransactionForTest(query =>
    cleanupFollowerRetentionForTest(
      {
        batchSize: 1,
        maxBatches: 1,
        now: new Date(Date.now() + 8 * 86_400_000),
        scope: { followerDistributionIds: [distributionId] },
      },
      query,
    ),
  )
}

describe('sent note retention', () => {
  it.each([
    ['posts', 'The IRS posted new instructions for Form 1040'],
    ['rss-feed-items', 'ecosystem: still recovering'],
  ] as const)(
    'keeps moderated notes for %s until the last notification is deleted',
    async (kind, note) => {
      const [sender, first, second] = await Promise.all([
        createTestUser(),
        createTestUser(),
        createTestUser(),
      ])
      await Promise.all([followUser(first, sender), followUser(second, sender)])
      const item =
        kind === 'posts'
          ? await createTestPost({ user: await createTestUser(), privacy: 'public' })
          : await createTestRssFeedItemWithUrl(
              await createTestRssFeedWithTiming((await createTestTopic()).id),
            )
      const check = vi
        .spyOn(provider, 'requestOpenAIModeration')
        .mockResolvedValueOnce(createOpenAIModerationResponse())
      onTestFinished(() => check.mockRestore())
      const request = createRequest()
      await request.authenticateAs(sender)
      const path = `/api/v1/${kind}/${item.id}/sends`
      const body = {
        audience: 'selected_followers',
        recipient_user_ids: [first.id, second.id],
        note,
      }
      const result = await request.post(path).send(body).expect(202)
      expect(check).toHaveBeenCalledOnce()
      const distributionId = result.body.distribution_id as string
      const { notificationsToDeliver } = await processFollowerDistributionChunk(distributionId)
      expect(notificationsToDeliver).toHaveLength(2)
      const [one, two] = notificationsToDeliver
      await deleteNotification(one!.userId, one!.notificationId)
      expect(await sweep(distributionId)).toMatchObject({ deleted: 0, hasMore: false })
      const page = await listNotifications(two!.userId)
      expect(page.public_texts[two!.notificationId]).toBe(note)
      await deleteNotification(two!.userId, two!.notificationId)
      expect(await sweep(distributionId)).toMatchObject({ deleted: 1, hasMore: false })
    },
  )
})
