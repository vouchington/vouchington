import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createPostModerationContent } from '@services/posts/content'
import { getPostModerationInput } from '@services/posts/moderation-input'
import {
  createTestUser,
  insertTestImage,
  insertTestPost,
  insertTestPostImage,
} from '@voucha/test-helpers'
import { loadSubjectState } from './subject-state.mts'

describe('autotagger loadSubjectState', () => {
  it('loads a post whose attached image is not published yet', async () => {
    const user = await createTestUser()
    const title = `Autotagger unpublished image ${randomUUID()}`
    const markdown = 'Post body with an unpublished image.'
    const postId = await insertTestPost({
      title,
      slug: `autotagger-unpublished-image-${randomUUID()}`,
      createdById: user.id,
      markdown,
    })
    const imageId = await insertTestImage(user.id)
    await insertTestPostImage({ postId, imageId, caption: 'Receipt screenshot' })
    const post = await getPostModerationInput(postId, { readOnly: false })
    if (!post) throw new Error('missing autotagger unpublished-image fixture')
    const inputSha256 = createPostModerationContent(post).content_sha256

    const buildState = await loadSubjectState({
      subject: { postId, rssFeedItemId: null },
      inputSha256,
    })

    expect(buildState).not.toBeNull()
    const state = await buildState!()
    expect(state).toContain(title)
    expect(state).toContain(markdown)
  })
})
