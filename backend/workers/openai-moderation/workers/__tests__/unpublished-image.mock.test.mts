import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { Job } from 'glide-mq'
import { beginPostModerationAttempt } from '@services/post-clearance'
import { createPostModerationContent } from '@services/posts/content'
import { getPostModerationInput } from '@services/posts/moderation-input'
import {
  createTestUser,
  getPostModerationData,
  insertTestImage,
  insertTestPost,
  insertTestPostImage,
  setPostModerationContentSha256,
} from '@voucha/test-helpers'
import { handleOpenAIModerationOmniSingleJob } from '../../processors/openai-moderation-omni-single.mts'

const requestOpenAIModeration = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock<typeof import('@modules/openai-utils/moderate')>(
  import('@modules/openai-utils/moderate'),
  async importOriginal => ({ ...(await importOriginal()), requestOpenAIModeration }),
)

describe('openai moderation post job with an unpublished image', () => {
  it('moderates the post and its image caption before the image is published', async () => {
    const creator = await createTestUser()
    const postId = await insertTestPost({
      title: `OpenAI unpublished image ${randomUUID()}`,
      slug: `openai-unpublished-image-${randomUUID()}`,
      createdById: creator.id,
      markdown: 'Post body with an unpublished image.',
      clearanceStatus: 'pending',
    })
    const imageId = await insertTestImage(creator.id)
    const caption = 'Receipt screenshot for verification'
    await insertTestPostImage({ postId, imageId, caption })
    const post = await getPostModerationInput(postId, { readOnly: false })
    if (!post) throw new Error('missing unpublished-image fixture')
    await setPostModerationContentSha256(postId, createPostModerationContent(post).content_sha256)
    const attempt = await beginPostModerationAttempt(postId, 'openai_omni')
    requestOpenAIModeration.mockResolvedValueOnce({
      id: 'mod_test',
      model: 'omni-moderation-latest',
      results: [{ flagged: false, categories: {}, category_scores: {} }],
    })

    const job = {
      data: { versionId: attempt!.version_id },
      name: 'openai-moderation.post',
    } as Job<{ versionId: string }>

    await expect(handleOpenAIModerationOmniSingleJob(job)).resolves.toEqual({ success: true })
    expect(requestOpenAIModeration).toHaveBeenCalledTimes(1)
    const input = requestOpenAIModeration.mock.calls[0]?.[0] as Array<{
      type: string
      text?: string
    }>
    expect(input.some(item => item.type === 'text' && item.text?.includes(caption))).toBe(true)
    await expect(getPostModerationData(postId)).resolves.toMatchObject({
      is_flagged_by_openai_omni_moderation: false,
    })
  })
})
