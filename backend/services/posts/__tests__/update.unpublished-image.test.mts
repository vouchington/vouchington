import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestImage,
  insertTestPost,
  insertTestPostImage,
} from '@voucha/test-helpers'
import { isPostModerationContentCurrent } from '@services/post-clearance/is-moderation-content-current'
import { createPostModerationContent } from '../content.mts'
import { getPostByAny } from '../get.mts'
import { getPostModerationInput } from '../moderation-input.mts'
import { updatePost } from '../update.mts'

describe('updatePost with an unpublished image', () => {
  it('stores a moderation hash that covers the image', async () => {
    const user = await createTestUser()
    const postId = await insertTestPost({
      title: `Edit with unpublished image ${randomUUID()}`,
      slug: `edit-unpublished-image-${randomUUID()}`,
      createdById: user.id,
      markdown: 'Post body before the edit.',
    })
    const imageId = await insertTestImage(user.id)
    await insertTestPostImage({ postId, imageId, caption: 'Receipt screenshot' })
    const post = await getPostByAny(postId, { readOnly: false })

    await updatePost(user, post!, { markdown: 'Post body after the edit.' })

    const edited = await getPostModerationInput(postId, { readOnly: false })
    expect(edited?.images).toHaveLength(1)
    const { content_sha256 } = createPostModerationContent(edited!)
    await expect(isPostModerationContentCurrent(postId, content_sha256)).resolves.toBe(true)
  })
})
