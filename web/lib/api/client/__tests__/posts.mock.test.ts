import { describe, it, expect, vi, afterEach } from 'vitest'
import type { PostMutationResponseBody } from '@/types/api-responses'
import { expectApiWrapperCall } from '@/test-helpers/api-wrapper'
import { loadWebApiFixture } from '@/test-helpers/api-responses/fixture-loader'
import { ApiError } from '@vouchington/api-client'

vi.mock(
  import('../instance'),
  () =>
    ({
      clientApi: {
        delete: vi.fn<VitestLooseMock>(),
        get: vi.fn<VitestLooseMock>(),
        patch: vi.fn<VitestLooseMock>(),
        post: vi.fn<VitestLooseMock>(),
        put: vi.fn<VitestLooseMock>(),
      },
    }) as unknown as typeof import('../instance'),
)

import { clientApi } from '../instance'
import { fetchPostAncestors, fetchPost, fetchPostDescendants } from '../posts'
import {
  addPostRating,
  createCommunityPost,
  createLinkPost,
  createPost,
  deletePost,
  deletePostRating,
  replacePostRatings,
  setPostImages,
  updatePost,
  updatePostRating,
} from '../post-mutations'

const mockDelete = vi.mocked(clientApi.delete)
const mockGet = vi.mocked(clientApi.get)
const mockPatch = vi.mocked(clientApi.patch)
const mockPost = vi.mocked(clientApi.post)
const mockPut = vi.mocked(clientApi.put)

describe('posts client', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('fetchPost', () => {
    it('reads one post through its encoded detail path', async () => {
      const response = loadWebApiFixture('native.topic-recommendation.detail.default')
      await expectApiWrapperCall({
        mock: mockGet,
        response,
        call: async () => (await fetchPost('comment root'))!,
        expectedArgs: ['/api/v1/posts/comment%20root'],
      })
    })

    it('returns null for a missing post but propagates other API errors', async () => {
      mockGet.mockRejectedValueOnce(new ApiError('Missing post', 404))
      await expect(fetchPost('missing-post')).resolves.toBeNull()
      const unavailable = new ApiError('Unavailable', 503)
      mockGet.mockRejectedValueOnce(unavailable)
      await expect(fetchPost('missing-post')).rejects.toBe(unavailable)
    })
  })

  describe('deletePost', () => {
    it('deletes the encoded post identifier', async () => {
      mockDelete.mockResolvedValueOnce({ outcome: 'removed_from_community' })

      expect(await deletePost('post 1')).toEqual({ outcome: 'removed_from_community' })

      expect(mockDelete).toHaveBeenCalledWith('/api/v1/posts/post%201')
      mockDelete.mockResolvedValueOnce({ outcome: 'deleted' })
      expect(await deletePost('post 1', true)).toEqual({ outcome: 'deleted' })
      expect(mockDelete).toHaveBeenLastCalledWith('/api/v1/posts/post%201?expected_removed=true')
    })

    it('rejects path separators before deleting', async () => {
      await expect(deletePost('post/1')).rejects.toThrow('Invalid identifier')

      expect(mockDelete).not.toHaveBeenCalled()
    })
  })

  describe('createLinkPost', () => {
    it('posts to /api/v1/posts with link type and url_id', async () => {
      mockPost.mockResolvedValueOnce({ post: { id: 'post-1' } })

      await createLinkPost({ url_id: 'url-123' })

      expect(mockPost).toHaveBeenCalledWith(
        '/api/v1/posts',
        { post_type: 'link', url_id: 'url-123' },
        { headers: { 'Idempotency-Key': expect.any(String) } },
      )
    })
  })

  describe('createPost', () => {
    it('reuses the admission key after a lost response', async () => {
      mockPost.mockRejectedValueOnce(new Error('network lost')).mockResolvedValueOnce({ post: {} })
      const input = { post_type: 'discussion' as const, markdown: 'Retry me' }

      await expect(createPost(input)).rejects.toThrow('network lost')
      await createPost(input)

      const firstKey = mockPost.mock.calls[0]?.[2]?.headers?.['Idempotency-Key']
      expect(mockPost.mock.calls[1]?.[2]?.headers?.['Idempotency-Key']).toBe(firstKey)
    })
  })

  describe('createCommunityPost', () => {
    it('reuses the admission key when the community slug changes', async () => {
      const options = {
        post_type: 'discussion' as const,
        community_id: 'community-1',
        markdown: 'Retry me',
      }
      mockPost.mockRejectedValueOnce(new Error('network lost')).mockResolvedValueOnce({ post: {} })

      await expect(createCommunityPost('old-community-slug', options)).rejects.toThrow(
        'network lost',
      )
      await createCommunityPost('new-community-slug', options)

      const firstKey = mockPost.mock.calls[0]?.[2]?.headers?.['Idempotency-Key']
      expect(mockPost.mock.calls[1]?.[2]?.headers?.['Idempotency-Key']).toBe(firstKey)
      expect(mockPost.mock.calls[1]?.[0]).toBe('/api/v1/communities/new-community-slug/posts')
    })

    it('posts to the encoded community endpoint with an admission key', async () => {
      const response: PostMutationResponseBody = {
        post: {
          id: 'post-1',
          post_type: 'discussion',
          title: 'Community post',
          markdown: 'Hello',
          root_post_id: null,
          created_by_id: 'user-1',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
          deleted_at: null,
          deleted_by_id: null,
          archived_at: null,
          archived_by_id: null,
          broadcast: 'everyone',
          privacy: 'public',
          is_anonymous: false,
          community_id: 'community-1',
          clearance_status: 'pending',
        },
      }
      const options = {
        post_type: 'discussion' as const,
        community_id: 'community-1',
        markdown: 'Hello',
      }

      await expectApiWrapperCall({
        mock: mockPost,
        response,
        call: () => createCommunityPost('community one', options),
        expectedArgs: [
          '/api/v1/communities/community%20one/posts',
          options,
          { headers: { 'Idempotency-Key': expect.any(String) } },
        ],
      })
    })
  })

  describe('post writes', () => {
    const updatedPost: PostMutationResponseBody = {
      post: {
        id: 'post-1',
        post_type: 'discussion',
        title: 'Updated',
        markdown: 'Edited',
        root_post_id: null,
        created_by_id: 'user-1',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
        deleted_at: null,
        deleted_by_id: null,
        archived_at: null,
        archived_by_id: null,
        broadcast: 'everyone',
        privacy: 'public',
        is_anonymous: false,
        community_id: 'community-1',
        clearance_status: 'pending',
      },
    }

    it('patches an existing post', async () => {
      const changes = { title: 'Updated', markdown: 'Edited' }
      await expectApiWrapperCall({
        mock: mockPatch,
        response: updatedPost,
        call: () => updatePost('post-1', changes),
        expectedArgs: ['/api/v1/posts/post-1', changes],
      })
    })

    it('posts a review rating', async () => {
      const input = { topic_id: 'topic-1', rating: 4, order_index: 1 }
      await expectApiWrapperCall({
        mock: mockPost,
        response: undefined,
        call: async () => {
          await addPostRating('post-1', input)
        },
        expectedArgs: ['/api/v1/posts/post-1/ratings', input],
      })
    })

    it('patches a review rating', async () => {
      const changes = { rating: 2, order_index: 0 }
      await expectApiWrapperCall({
        mock: mockPatch,
        response: undefined,
        call: async () => {
          await updatePostRating('post-1', 'topic-1', changes)
        },
        expectedArgs: ['/api/v1/posts/post-1/ratings/topic-1', changes],
      })
    })

    it('replaces a review rating set in one request', async () => {
      const ratings = [{ topic_id: 'topic-1', rating: 4, order_index: 0 }]
      const expected_ratings = [{ topic_id: 'topic-1', rating: 3, order_index: 0 }]
      await expectApiWrapperCall({
        mock: mockPut,
        response: undefined,
        call: () => replacePostRatings('post-1', ratings, expected_ratings),
        expectedArgs: ['/api/v1/posts/post-1/ratings', { ratings, expected_ratings }],
      })
    })

    it('deletes a review rating', async () => {
      await expectApiWrapperCall({
        mock: mockDelete,
        response: undefined,
        call: async () => {
          await deletePostRating('post-1', 'topic-1')
        },
        expectedArgs: ['/api/v1/posts/post-1/ratings/topic-1'],
      })
    })

    it('replaces the post image list', async () => {
      const images = [{ image_id: 'image-1', order_index: 0, caption: 'Cover' }]
      await expectApiWrapperCall({
        mock: mockPut,
        response: loadWebApiFixture('native.posts.images.placement.default'),
        call: () => setPostImages('post-1', images, []),
        expectedArgs: ['/api/v1/posts/post-1/images', { images, expected_images: [] }],
      })
    })
  })

  describe('fetchPostDescendants', () => {
    it('forwards pagination options for the encoded post identifier', async () => {
      const page = {
        results: [],
        page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
      }
      mockGet.mockResolvedValueOnce(page)

      const result = await fetchPostDescendants('post one', { after: 'cursor-1', limit: 20 })

      expect(mockGet).toHaveBeenCalledWith('/api/v1/posts/post%20one/descendants', {
        searchParams: { after: 'cursor-1', limit: 20 },
      })
      expect(result).toBe(page)
    })
  })

  describe('fetchPostAncestors', () => {
    it('forwards bounded reverse-pagination options for the encoded post identifier', async () => {
      const page = {
        results: [],
        page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
      }
      mockGet.mockResolvedValueOnce(page)

      const result = await fetchPostAncestors('post one', { after: 'cursor-1', limit: 5 })

      expect(mockGet).toHaveBeenCalledWith('/api/v1/posts/post%20one/ancestors', {
        searchParams: { after: 'cursor-1', limit: 5 },
      })
      expect(result).toBe(page)
    })
  })
})
