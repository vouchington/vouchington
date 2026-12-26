import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  deleteTestPost,
  getPostClearanceChanges,
  getTestPostClearanceState,
  insertTestPost,
  setPostLLMModerationContentSha256,
} from '@voucha/test-helpers'
import { createPostModerationContent } from '@services/posts/content'
import { getPostByAny } from '@services/posts/get'
import type { Post } from '@services/posts/types'
import { reconcileEntity } from '../reconciliation.mts'
import { reconcileEntityBatches } from '../reconciliation-batches.mts'

describe('reconciliation replay of a post_updated content edit', () => {
  it('keeps an approved post approved when its content digest is unchanged', async () => {
    const creator = await createTestUser()
    const postId = await insertTestPost({
      title: `Replayed edit ${randomUUID()}`,
      slug: `replayed-edit-${randomUUID()}`,
      createdById: creator.id,
      markdown: 'Edited body that moderation already approved',
      clearanceStatus: 'approved',
    })
    const post = (await getPostByAny(postId)) as Post
    await setPostLLMModerationContentSha256(
      postId,
      createPostModerationContent(post).content_sha256,
    )
    const changesBefore = await getPostClearanceChanges(postId)

    await reconcileEntity({
      entityType: 'post_updated',
      entityId: postId,
      changedAtEpochUs: '1',
      contentChanged: true,
    })

    await expect(getTestPostClearanceState(postId)).resolves.toMatchObject({
      approved_at: expect.any(Date),
      rejected_at: null,
    })
    expect(await getPostClearanceChanges(postId)).toEqual(changesBefore)
  })
})

describe('reconciliation replay of an update to a post deleted since', () => {
  it('passes over the deleted post and reaches the next candidate', async () => {
    const creator = await createTestUser()
    const postId = await insertTestPost({
      title: `Deleted after update ${randomUUID()}`,
      slug: `deleted-after-update-${randomUUID()}`,
      createdById: creator.id,
      markdown: 'Body',
    })
    await deleteTestPost(postId)
    const candidates = ['post_updated', 'post_deleted'] as const

    await expect(
      reconcileEntityBatches(
        (async function* () {
          yield candidates.map(entityType => ({
            entityType,
            entityId: postId,
            changedAtEpochUs: '1',
          }))
        })(),
        reconcileEntity,
        {
          hasMore: () => false,
          onMore: async () => {},
          enqueueReportingDays: async () => {},
        },
      ),
    ).resolves.toEqual({ reconciled: 2, hasMore: false })
  })
})
