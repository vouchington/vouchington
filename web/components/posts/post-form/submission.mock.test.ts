import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { setPostImages, updatePost } from '@/lib/api/client/post-mutations'
import { updateMyFinancialProfile } from '@/lib/api/client/financial-profile'
import type { Post } from '@/types/posts'
import { submitPost, type SubmitPostInput } from './submission'

const t = createTranslator('en-US', enMessages)

vi.mock(import('@/lib/api/client/post-mutations'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    updatePost: vi.fn<typeof actual.updatePost>(),
    setPostImages: vi.fn<typeof actual.setPostImages>(),
  }
})

vi.mock(import('@/lib/api/client/financial-profile'), async importOriginal => {
  const actual = await importOriginal()
  return { ...actual, updateMyFinancialProfile: vi.fn<typeof actual.updateMyFinancialProfile>() }
})

const mockUpdatePost = vi.mocked(updatePost)

const storedExperienceData = {
  topic_ids: ['topic-1'],
  result: 'approved',
  credit_score_range: '740-799',
}

function buildInput(): SubmitPostInput {
  const post = {
    id: 'post-1',
    post_type: 'experience',
    experience_template_key: 'credit_card',
    structured_data: storedExperienceData,
    images: [],
  } as unknown as Post

  return {
    audienceEdited: false,
    anonymityEdited: false,
    broadcast: 'everyone',
    contentLocked: false,
    experienceTemplateKey: 'credit_card',
    discussionCategories: [],
    hpPhone: '',
    hpWebsite: '',
    images: [],
    onContentSaved: vi.fn<SubmitPostInput['onContentSaved']>(),
    originalImages: [],
    initialRelatedUrls: [],
    isAnonymous: false,
    isEdit: true,
    language: null,
    markdown: 'Updated description',
    post,
    postType: 'experience',
    privacy: 'public',
    reviewTopics: [],
    saveRatings: vi.fn<SubmitPostInput['saveRatings']>(),
    saveToProfile: false,
    structuredData: { ...storedExperienceData, topic_name: 'Card topic' },
    title: 'Updated title',
  }
}

describe('submitPost experience updates', () => {
  afterEach(() => vi.clearAllMocks())

  it('saves the requested financial profile even when the image edit conflicts', async () => {
    const input = buildInput()
    input.saveToProfile = true
    input.originalImages = [
      {
        image_id: 'img-1',
        placement_id: 'placement-1',
        placement_revision: 1,
        order_index: 0,
        caption: '',
      },
    ]
    mockUpdatePost.mockResolvedValueOnce({ post: input.post! })
    const conflict = new ApiError('Post images changed', 409, { code: 'POST_IMAGES_CHANGED' })
    vi.mocked(setPostImages).mockRejectedValueOnce(conflict)

    await expect(submitPost(input, t)).rejects.toBe(conflict)

    expect(updateMyFinancialProfile).toHaveBeenCalledExactlyOnceWith(
      { credit_score_range: '740-799' },
      'post-1',
    )
  })

  it('patches only the audience fields changed in this editor', async () => {
    const input = buildInput()
    input.isAnonymous = true
    input.anonymityEdited = true
    mockUpdatePost.mockResolvedValue({ post: input.post! } as never)
    await submitPost(input, t)
    const changes = mockUpdatePost.mock.calls[0]![1]
    expect(changes).toHaveProperty('is_anonymous', true)
    expect(changes).not.toHaveProperty('privacy')
    expect(changes).not.toHaveProperty('broadcast')
  })

  it('omits unchanged experience data when saving an unrelated edit', async () => {
    const input = buildInput()
    mockUpdatePost.mockResolvedValue({ post: input.post! } as never)

    await submitPost(input, t)

    const changes = mockUpdatePost.mock.calls[0]![1]
    expect(changes).not.toHaveProperty('experience_template_key')
    expect(changes).not.toHaveProperty('structured_data')
    expect(changes).toMatchObject({ title: input.title, markdown: input.markdown })
  })

  it('still sends experience data when the topic set changes', async () => {
    const input = buildInput()
    input.structuredData = { ...input.structuredData, topic_ids: ['topic-2'] }
    mockUpdatePost.mockResolvedValue({ post: input.post! } as never)

    await submitPost(input, t)

    expect(mockUpdatePost.mock.calls[0]![1]).toMatchObject({
      experience_template_key: 'credit_card',
      structured_data: {
        topic_ids: ['topic-2'],
        result: 'approved',
        credit_score_range: '740-799',
      },
    })
  })

  it('keeps a locked story edit on the story-only update path', async () => {
    const input = buildInput()
    const story = { id: 'story-1', post_type: 'story', images: [] } as unknown as Post
    input.post = story
    input.postType = 'story'
    input.contentLocked = true
    mockUpdatePost.mockResolvedValue({ post: story } as never)

    await submitPost(input, t)

    const changes = mockUpdatePost.mock.calls[0]![1]
    expect(changes).not.toHaveProperty('experience_template_key')
    expect(changes).not.toHaveProperty('structured_data')
    expect(changes).not.toHaveProperty('title')
    expect(changes).not.toHaveProperty('markdown')
  })
})
