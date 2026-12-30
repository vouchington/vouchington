import { ApiError } from '@vouchington/api-client'
import { basePost } from '@/test-helpers/components/posts/post-detail-rendering-fixture'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { communityPendingPostsHref } from '@/lib/links/entity-href'
import { usePostFormSubmit } from '../submit-handler'
import { PostSavedWithRatingError, submitPost, type SubmitPostInput } from '../submission'

vi.mock(import('../submission'), async () => {
  const actual = await vi.importActual<typeof import('../submission')>('../submission')
  return {
    ...actual,
    submitPost: vi.fn<(typeof import('../submission'))['submitPost']>(),
  }
})

const { toastMock } = vi.hoisted(() => {
  const mock = Object.assign(vi.fn<VitestLooseMock>(), {
    error: vi.fn<VitestLooseMock>(),
    success: vi.fn<VitestLooseMock>(),
  })
  return { toastMock: mock }
})

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: toastMock,
    }) as unknown as typeof import('sonner'),
)

vi.mock(import('@/lib/on-error'), () => ({
  default: (
    err: unknown,
    options: { fallback: string; displayMessageByCode?: Record<string, string> },
  ) => {
    const code =
      err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
        ? err.code
        : undefined
    const message = (code && options.displayMessageByCode?.[code]) ?? options.fallback
    toastMock.error(message)
    return message
  },
  onSuccess: (message: string) => {
    toastMock.success(message)
  },
}))

const mockedSubmitPost = vi.mocked(submitPost)

function buildInput(): SubmitPostInput {
  return {
    audienceEdited: false,
    anonymityEdited: false,
    broadcast: 'everyone',
    contentLocked: false,
    experienceTemplateKey: null,
    discussionCategories: [],
    hpPhone: '',
    hpWebsite: '',
    images: [],
    onContentSaved: vi.fn<SubmitPostInput['onContentSaved']>(),
    originalImages: [],
    initialRelatedUrls: [],
    isAnonymous: false,
    isEdit: false,
    language: null,
    markdown: '',
    postType: 'discussion',
    privacy: 'public',
    reviewTopics: [],
    saveRatings: vi.fn<SubmitPostInput['saveRatings']>(),
    saveToProfile: false,
    structuredData: {} as SubmitPostInput['structuredData'],
    title: 'Hello',
  }
}

describe('usePostFormSubmit', () => {
  beforeEach(() => vi.clearAllMocks())

  it('opens the username dialog when submit fails with IDENTITY_REQUIRED', async () => {
    const router = { push: vi.fn<VitestLooseMock>() }
    mockedSubmitPost.mockRejectedValueOnce(
      new ApiError('Identity required', 409, { code: 'IDENTITY_REQUIRED' }),
    )

    const { result } = renderHook(() =>
      usePostFormSubmit({
        isEdit: false,
        router,
        submitInput: buildInput,
      }),
    )

    await act(async () => {
      await result.current.handleSubmitPost()
    })

    await waitFor(() => {
      expect(result.current.usernameDialogOpen).toBe(true)
    })
    expect(result.current.isSubmitting).toBe(false)
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(router.push).not.toHaveBeenCalled()
  })

  it('shows image placement recovery guidance when post creation hits the limit', async () => {
    mockedSubmitPost.mockRejectedValueOnce(
      new ApiError('Image placement limit reached', 409, { code: 'IMAGE_PLACEMENT_LIMIT_REACHED' }),
    )
    const router = { push: vi.fn<VitestLooseMock>() }
    const { result } = renderHook(() =>
      usePostFormSubmit({ isEdit: false, router, submitInput: buildInput }),
    )

    await act(async () => {
      await result.current.handleSubmitPost()
    })

    expect(toastMock.error).toHaveBeenCalledWith(
      'This image is already used in many places. Remove it from another profile, topic, community, or post before adding it here.',
    )
  })

  it('shows translated post image capacity guidance', async () => {
    mockedSubmitPost.mockRejectedValueOnce(
      Object.assign(new Error('capacity'), { code: 'POST_IMAGE_LIMIT_REACHED' }),
    )
    const router = { push: vi.fn<VitestLooseMock>() }
    const { result } = renderHook(() =>
      usePostFormSubmit({ isEdit: false, router, submitInput: buildInput }),
    )
    await act(async () => {
      await result.current.handleSubmitPost()
    })
    expect(toastMock.error).toHaveBeenCalledWith(
      'This post has reached its image limit. Remove an image before adding another.',
    )
  })

  it('names the text limit the server applied', async () => {
    mockedSubmitPost.mockRejectedValueOnce(
      new ApiError('too long', 422, { code: 'POST_MARKDOWN_TOO_LONG', limit: 5000 }),
    )
    const router = { push: vi.fn<VitestLooseMock>() }
    const { result } = renderHook(() =>
      usePostFormSubmit({ isEdit: false, router, submitInput: buildInput }),
    )
    await act(async () => {
      await result.current.handleSubmitPost()
    })
    expect(toastMock.error).toHaveBeenCalledWith('Use 5000 characters or fewer.')
  })

  it('shows translated category recovery guidance without an upgrade suggestion', async () => {
    mockedSubmitPost.mockRejectedValueOnce(
      Object.assign(new Error('capacity'), { code: 'POST_CATEGORY_LIMIT_REACHED' }),
    )
    const router = { push: vi.fn<VitestLooseMock>() }
    const { result } = renderHook(() =>
      usePostFormSubmit({ isEdit: false, router, submitInput: buildInput }),
    )
    await act(async () => {
      await result.current.handleSubmitPost()
    })
    expect(toastMock.error).toHaveBeenCalledWith(
      'This post has too many categories. Remove some categories or hashtags and try again.',
    )
    expect(router.push).not.toHaveBeenCalled()
  })

  it('keeps the saved review open when rating replacement conflicts', async () => {
    const router = { push: vi.fn<VitestLooseMock>() }
    const cause = new ApiError('Conflict', 409, { code: 'POST_WRITE_SERIALIZATION_CONFLICT' })
    mockedSubmitPost.mockRejectedValueOnce(
      new PostSavedWithRatingError({ ...basePost, post_type: 'review' }, cause),
    )
    const { result } = renderHook(() =>
      usePostFormSubmit({ isEdit: true, router, submitInput: buildInput }),
    )
    await act(() => result.current.handleSubmitPost())
    expect(toastMock.error).toHaveBeenCalledWith(
      'Post saved. Your ratings weren’t saved. Try again.',
    )
    expect(router.push).not.toHaveBeenCalled()
    expect(result.current.isSubmitting).toBe(false)
    expect(result.current.isSaved).toBe(false)
  })

  it.each([
    [new Error('rating failed'), 'Post saved, but some rating changes may not have saved'],
    [
      new ApiError('internal server error', 503),
      'Post saved, but some rating changes may not have saved',
    ],
    [new ApiError('Invalid rating', 422), 'Post saved, but some ratings failed: Invalid rating'],
  ] as const)(
    'routes to the saved post and explains the rating failure for %s',
    async (cause, message) => {
      const router = { push: vi.fn<VitestLooseMock>() }
      mockedSubmitPost.mockRejectedValueOnce(new PostSavedWithRatingError(basePost, cause))

      const { result } = renderHook(() =>
        usePostFormSubmit({
          isEdit: true,
          router,
          submitInput: buildInput,
        }),
      )

      await act(() => result.current.handleSubmitPost())

      expect(toastMock.error).toHaveBeenCalledWith(expect.stringContaining(message))
      expect(router.push).toHaveBeenCalledWith('/discussion/post-1')
    },
  )

  it('routes raid-mode pending community submissions from response metadata', async () => {
    const router = { push: vi.fn<VitestLooseMock>() }
    mockedSubmitPost.mockResolvedValueOnce({
      post: { id: 'post-1', post_type: 'discussion' } as never,
      communityPostReview: {
        community_id: 'community-1',
        post_id: 'post-1',
        approved_at: null,
        rejected_at: null,
        unpublished_at: null,
      },
    })

    const { result } = renderHook(() =>
      usePostFormSubmit({
        communitySlug: 'raid-community',
        isEdit: false,
        router,
        submitInput: buildInput,
      }),
    )

    await act(async () => {
      await result.current.handleSubmitPost()
    })

    expect(router.push).toHaveBeenCalledWith(communityPendingPostsHref({ slug: 'raid-community' }))
  })

  it('shows the generic error toast on unexpected submit errors', async () => {
    const router = { push: vi.fn<VitestLooseMock>() }
    mockedSubmitPost.mockRejectedValueOnce(new Error('Network down'))

    const { result } = renderHook(() =>
      usePostFormSubmit({
        isEdit: false,
        router,
        submitInput: buildInput,
      }),
    )

    await act(async () => {
      await result.current.handleSubmitPost()
    })

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('An unexpected error occurred')
    })
    expect(result.current.isSubmitting).toBe(false)
  })

  it('closing the username dialog leaves the form usable', async () => {
    const router = { push: vi.fn<VitestLooseMock>() }
    mockedSubmitPost.mockRejectedValueOnce(
      new ApiError('Identity required', 409, { code: 'IDENTITY_REQUIRED' }),
    )

    const { result } = renderHook(() =>
      usePostFormSubmit({
        isEdit: false,
        router,
        submitInput: buildInput,
      }),
    )

    await act(async () => {
      await result.current.handleSubmitPost()
    })

    expect(result.current.usernameDialogOpen).toBe(true)

    act(() => {
      result.current.handleUsernameClose()
    })

    expect(result.current.usernameDialogOpen).toBe(false)
    expect(result.current.isSubmitting).toBe(false)
  })
})
