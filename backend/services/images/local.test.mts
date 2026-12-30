import assert from 'node:assert'
import { it, expect, describe } from 'vitest'
import { createPostModerationContent } from '@services/posts/content'
import { getPostModerationInput } from '@services/posts/moderation-input'
import {
  createTestUser,
  getPostLLMModerationContentSha256,
  insertTestImage,
  insertTestPost,
  insertTestPostImage,
} from '@voucha/test-helpers'
import { getNextTestImageDeletionRetirementPage } from '@voucha/test-helpers/image-deletion'
import { deleteImageById, processImageDeletionPage } from './delete.mts'

describe('local', () => {
  it('deleteImageById - handles non-existent image gracefully', async () => {
    await expect(deleteImageById('00000000-0000-0000-0000-000000000000')).resolves.toBeUndefined()
  })

  it('deleteImageById - requeues moderation for posts using the deleted image', async () => {
    const creator = await createTestUser()
    expect(creator).toBeTruthy()
    const suffix = Math.random().toString(36).slice(2, 10)
    const postId = await insertTestPost({
      title: `Deleted image moderation ${suffix}`,
      slug: `deleted-image-moderation-${suffix}`,
      createdById: creator!.id,
      markdown: 'Post body with deleted image',
      clearanceStatus: 'pending',
    })
    const imageId = await insertTestImage(creator!.id)
    await insertTestPostImage({ postId, imageId })

    await deleteImageById(imageId)
    const page = await getNextTestImageDeletionRetirementPage(imageId, new Set())
    await processImageDeletionPage(imageId, { retirement: page.retirement })

    const post = await getPostModerationInput(postId)
    assert(post)
    const { content_sha256 } = createPostModerationContent(post)
    await expect(getPostLLMModerationContentSha256(postId)).resolves.toEqual(content_sha256)
  })
})
