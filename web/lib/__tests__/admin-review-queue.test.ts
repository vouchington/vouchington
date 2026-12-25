import { describe, expect, it } from 'vitest'
import { getAdminReviewQueuePostHref } from '../admin-review-queue'
import type { AdminReviewQueuePost } from '@/types/admin-review-queue'

function makePost(overrides: Partial<AdminReviewQueuePost> = {}): AdminReviewQueuePost {
  return {
    id: 'post-1',
    title: 'Review queue post',
    post_label: 'Review queue post',
    declared_language: null,
    lingua_rs_detected_language: null,
    slug: null,
    markdown_preview: '',
    post_type: 'discussion',
    created_by_id: 'user-1',
    created_at: '2026-01-01T00:00:00Z',
    root_post_id: null,
    root_post_type: null,
    root_slug: null,
    clearance_status: 'pending',
    clearance_updated_at: null,
    moderation_summary: {
      disposition: null,
      reason_codes: [],
      evidence_summary: { flagged_category_count: 0, signal_count: 0 },
    },
    media_reveal: { requires_reveal: false, images: [] },
    ...overrides,
  }
}

describe('getAdminReviewQueuePostHref', () => {
  it('uses the natural slug for a post and omits a route when it is absent', () => {
    expect(getAdminReviewQueuePostHref(makePost({ slug: 'review-queue-post' }))).toBe(
      '/discussion/review-queue-post',
    )
    expect(getAdminReviewQueuePostHref(makePost())).toBeNull()
  })

  it.each([
    ['link', '/link/held-post'],
    ['blog_post', '/blog-post/held-post'],
  ] as const)('links a %s and a comment under it to its own page', (postType, path) => {
    expect(getAdminReviewQueuePostHref(makePost({ slug: 'held-post', post_type: postType }))).toBe(
      path,
    )
    expect(
      getAdminReviewQueuePostHref(
        makePost({
          id: 'comment-1',
          post_type: 'comment',
          root_post_id: 'root-1',
          root_post_type: postType,
          root_slug: 'held-post',
        }),
      ),
    ).toBe(`${path}/comment/comment-1`)
  })

  it('links comments to routable post comment paths', () => {
    expect(
      getAdminReviewQueuePostHref(
        makePost({
          id: 'comment-1',
          post_type: 'comment',
          root_post_id: 'root-1',
          root_post_type: 'review',
          root_slug: 'root-review',
        }),
      ),
    ).toBe('/review/root-review/comment/comment-1')
  })

  it('routes topic recommendation comments to the review queue fallback', () => {
    expect(
      getAdminReviewQueuePostHref(
        makePost({
          id: 'comment-1',
          title: 'Recommended topic',
          post_label: 'Recommended topic',
          post_type: 'comment',
          root_post_id: 'root-1',
          root_post_type: 'topic_recommendation',
        }),
      ),
    ).toBe('/topic-recommendations?q=Recommended%20topic')
  })

  it('omits a comment route when its root has no natural slug', () => {
    expect(
      getAdminReviewQueuePostHref(
        makePost({ post_type: 'comment', root_post_id: 'root-1', root_post_type: 'review' }),
      ),
    ).toBeNull()
  })
})
