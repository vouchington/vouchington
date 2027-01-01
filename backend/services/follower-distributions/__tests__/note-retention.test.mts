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
  setPostModerationFlaggedForTest,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { dataRetentionConfig } from '@services/data-retention/config'
import { cleanupFollowerRetentionForTest } from '@voucha/test-helpers/federation-retention-scopes'
import { withCommittedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { waitForContendingWrite } from '@voucha/test-helpers/commit-during-write'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { createTestReAuthenticationClaim } from '@voucha/test-helpers/re-authentication'
import { drainUserDeletionForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { deleteOwnAccount } from '@services/users/delete'
import { getFollowerDistributionNoteForTest } from '@voucha/test-helpers/sql-follower-distribution'
import * as provider from '@modules/openai-utils/moderate'
import {
  deleteNotification,
  listNotifications,
  reconcileNotificationsForPost,
} from '@services/notifications'
import { sendPostToFollowers, sharePostWithFollowers } from '../create.mts'
import { processFollowerDistributionChunk } from '../process.mts'

function sweep(distributionId: string, daysFromNow = 8) {
  return withCommittedPostgresTransactionForTest(query =>
    cleanupFollowerRetentionForTest(
      {
        batchSize: 1,
        maxBatches: 1,
        now: new Date(Date.now() + daysFromNow * 86_400_000),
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

describe('note retention for a notification the system pruned', () => {
  async function sendPrunedNote() {
    const [sender, recipient, creator] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    await followUser(recipient, sender)
    const post = await createTestPost({ user: creator, privacy: 'public' })
    const check = vi
      .spyOn(provider, 'requestOpenAIModeration')
      .mockResolvedValueOnce(createOpenAIModerationResponse())
    onTestFinished(() => check.mockRestore())
    const { distribution_id } = await sendPostToFollowers(sender, post.id, {
      audience: 'selected_followers',
      recipient_user_ids: [recipient.id],
      note: 'Private words',
    })
    const chunk = await processFollowerDistributionChunk(distribution_id)
    const { notificationId } = chunk.notificationsToDeliver[0]!
    await setPostModerationFlaggedForTest({ postId: post.id, flagged: true })
    await expect(reconcileNotificationsForPost(post.id)).resolves.toMatchObject({ pruned: 1 })
    return { sender, recipient, post, notificationId, distributionId: distribution_id }
  }

  it('gives a restored notification its note', async () => {
    const { recipient, post, notificationId, distributionId } = await sendPrunedNote()

    expect(await sweep(distributionId)).toMatchObject({ deleted: 0 })
    await setPostModerationFlaggedForTest({ postId: post.id, flagged: false })
    await reconcileNotificationsForPost(post.id)

    const page = await listNotifications(recipient.id)
    expect(page.public_texts[notificationId]).toBe('Private words')
  })

  it('keeps every send until a raised delivery window passes', async () => {
    const { recipient, distributionId } = await sendPrunedNote()
    // A deleted recipient holds no note, so only the delivery window keeps this send.
    await deleteOwnAccount(await createTestReAuthenticationClaim(recipient.id))
    await dataRetentionConfig.waitForInitialization()
    onTestFinished(
      overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
        follower_delivery_retention_days: 30,
      }),
    )

    expect(await sweep(distributionId, 29)).toMatchObject({ deleted: 0 })
    expect(await sweep(distributionId, 31)).toMatchObject({ deleted: 1 })
  })

  it('erases the note once the notification was pruned longer ago than the limit', async () => {
    const { distributionId } = await sendPrunedNote()
    await dataRetentionConfig.waitForInitialization()
    onTestFinished(
      overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
        pruned_send_note_retention_days: 30,
      }),
    )

    expect(await sweep(distributionId, 29)).toMatchObject({ deleted: 0 })
    expect(await sweep(distributionId, 31)).toMatchObject({ deleted: 1 })
    expect(await getFollowerDistributionNoteForTest(distributionId)).toBeFalsy()
  })

  it('erases the note when the sender deletes their account', async () => {
    const { sender, distributionId } = await sendPrunedNote()
    const claim = await createTestReAuthenticationClaim(sender.id)

    await deleteOwnAccount(claim).then(drainUserDeletionForTest)

    expect(await getFollowerDistributionNoteForTest(distributionId)).toBeFalsy()
  })

  it('does not hold the note for a recipient who deleted their account', async () => {
    const { recipient, distributionId } = await sendPrunedNote()

    await deleteOwnAccount(await createTestReAuthenticationClaim(recipient.id))

    expect(await sweep(distributionId)).toMatchObject({ deleted: 1 })
  })
})

describe('a note racing account deletion', () => {
  it.each(['share', 'send'] as const)(
    'erases the note of a %s that commits while its sender is being deleted',
    async kind => {
      const [sender, recipient, creator] = await Promise.all([
        createTestUser(),
        createTestUser(),
        createTestUser(),
      ])
      await followUser(recipient, sender)
      const post = await createTestPost({ user: creator, privacy: 'public' })
      const check = vi
        .spyOn(provider, 'requestOpenAIModeration')
        .mockResolvedValueOnce(createOpenAIModerationResponse())
      onTestFinished(() => check.mockRestore())
      // Proved before the send, so the deletion's first contended statement is its user-row lock.
      const claim = await createTestReAuthenticationClaim(sender.id)
      let deletion: Promise<void> | undefined
      const restore = afterPostgresTransactionQueryForTest(
        '/* createDistribution */',
        values => values.includes(sender.id),
        async transaction => {
          deletion = deleteOwnAccount(claim).then(drainUserDeletionForTest)
          // Deletion must queue behind this uncommitted note, or its erasure cannot see it.
          await waitForContendingWrite(transaction, 'deleteUser:lockUserRow', deletion)
        },
      )
      onTestFinished(restore)

      const { distribution_id } = await (kind === 'share'
        ? sharePostWithFollowers(sender, post.id, 'Private words')
        : sendPostToFollowers(sender, post.id, {
            audience: 'selected_followers',
            recipient_user_ids: [recipient.id],
            note: 'Private words',
          }))
      await deletion

      expect(await getFollowerDistributionNoteForTest(distribution_id)).toBeFalsy()
    },
  )
})
