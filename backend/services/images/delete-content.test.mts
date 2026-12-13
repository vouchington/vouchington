import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createPostModerationContent } from '@services/posts/content'
import { getPostModerationInput } from '@services/posts/moderation-input'
import { updatePost } from '@services/posts/update'
import {
  createTestUser,
  getPostImageRevisionsForTest,
  getPostModerationResetState,
  insertTestImage,
  insertTestPost,
  insertTestPostImage,
  markImageDeleted,
} from '@voucha/test-helpers'
import { raceDeletionWithEdit } from '@voucha/test-helpers/image-deletion'
import { processImageDeletionPage } from './delete.mts'

async function pendingPost() {
  const user = await createTestUser()
  const postId = await insertTestPost({
    createdById: user.id,
    title: 'Before deletion',
    slug: randomUUID(),
    markdown: 'Original post content',
    clearanceStatus: 'pending',
  })
  const imageId = await insertTestImage(user.id)
  await insertTestPostImage({ postId, imageId, orderIndex: 1, caption: 'Removed' })
  return { user, postId, imageId }
}

async function verifyHash(postId: string) {
  const input = await getPostModerationInput(postId, { readOnly: false })
  if (!input) throw new Error('Missing moderation input')
  const state = await getPostModerationResetState(postId)
  expect(state?.llm_moderation_content_sha256).toEqual(
    createPostModerationContent(input).content_sha256,
  )
  return input
}

describe('image deletion content', () => {
  it('keeps the edited content hash when deletion skips clearance reset on a pending post', async () => {
    const { user, postId, imageId } = await pendingPost()
    const post = await getPostModerationInput(postId, { readOnly: false })
    if (!post) throw new Error('Missing pending post')
    const before = await getPostModerationResetState(postId)
    await markImageDeleted(imageId)
    const title = 'Edited during image deletion'
    await raceDeletionWithEdit(
      postId,
      () => processImageDeletionPage(imageId, { retirement: { family: 'complete' } }),
      () => updatePost(user, post, { title }),
    )
    expect((await verifyHash(postId)).title).toBe(title)
    expect((await getPostModerationResetState(postId))?.clearance_version).toBe(
      before?.clearance_version,
    )
  })

  it('retains retired attachments in ordered deletion history and hashes only active captions', async () => {
    const { user, postId, imageId } = await pendingPost()
    const last = await insertTestImage(user.id)
    const retired = await insertTestImage(user.id)
    const first = await insertTestImage(user.id)
    await insertTestPostImage({ postId, imageId: last, orderIndex: 3, caption: 'Last caption' })
    await insertTestPostImage({
      postId,
      imageId: retired,
      orderIndex: 2,
      caption: 'Retired caption',
    })
    await insertTestPostImage({ postId, imageId: first, orderIndex: 0, caption: 'First caption' })
    await markImageDeleted(retired)
    await markImageDeleted(imageId)
    await processImageDeletionPage(imageId, { retirement: { family: 'complete' } })
    const revisions = await getPostImageRevisionsForTest(postId)
    expect(revisions.map(row => row.changes.post_images)).toEqual([
      { before: [first, imageId, retired, last], after: [first, retired, last] },
    ])
    expect((await verifyHash(postId)).images).toMatchObject([
      { image_id: first, caption: 'First caption' },
      { image_id: last, caption: 'Last caption' },
    ])
  })
})
