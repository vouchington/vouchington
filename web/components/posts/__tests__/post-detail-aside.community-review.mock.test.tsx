import type { ReactNode } from 'react'
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createTranslator } from '@ts-shared/ui-messages'
import { loadJsonMessages } from '@/lib/i18n/load-json-messages'
import { basePost } from '@/test-helpers/components/posts/post-detail-rendering.mock-support'
import { PostDetailAside } from '../post-detail-aside'

const t = createTranslator('en', await loadJsonMessages('en'))
const { mockRelatedAside } = vi.hoisted(() => ({ mockRelatedAside: vi.fn<VitestLooseMock>() }))

// Renders the sections directly: their ordering is not what this test is about.
vi.mock(import('@/components/sequential-suspense'), () => ({
  SequentialSuspense: (({ children }: { children: ReactNode }) => <div>{children}</div>) as never,
}))
vi.mock(import('@/components/posts/post-author-aside'), () => ({
  PostAuthorAside: (() => null) as never,
}))
vi.mock(import('@/components/posts/post-follow-context'), () => ({
  default: (() => null) as never,
}))
vi.mock(import('@/components/posts/post-referral-links-aside'), () => ({
  PostReferralLinksAside: (() => null) as never,
}))
vi.mock(import('@/components/asides/contribute-cta-aside'), () => ({
  ContributeCtaAside: (() => null) as never,
}))
vi.mock(import('@/components/tags/post-related-topics-aside'), () => ({
  PostRelatedTopicsAside: (({ showVoting }: { showVoting?: boolean }) => {
    mockRelatedAside('topics', showVoting)
    return null
  }) as never,
}))
vi.mock(import('@/components/tags/post-related-posts-aside'), () => ({
  PostRelatedPostsAside: (({ showVoting }: { showVoting?: boolean }) => {
    mockRelatedAside('posts', showVoting)
    return null
  }) as never,
}))
vi.mock(import('@/components/tags/post-related-urls-aside'), () => ({
  PostRelatedUrlsAside: (({ showVoting }: { showVoting?: boolean }) => {
    mockRelatedAside('urls', showVoting)
    return null
  }) as never,
}))

describe('PostDetailAside community review state', () => {
  it.each([
    ['pending_approval', false],
    ['automod_held', false],
    [undefined, true],
  ] as const)('passes %s on as related-tag voting %s', (state, showVoting) => {
    mockRelatedAside.mockClear()

    render(
      <PostDetailAside
        t={t}
        post={{ ...basePost, created_by: undefined }}
        authorAside={null}
        communityReviewState={state}
      />,
    )

    for (const kind of ['topics', 'posts', 'urls']) {
      expect(mockRelatedAside).toHaveBeenCalledWith(kind, showVoting)
    }
  })

  it.each(['community_removed', 'community_rejected'] as const)(
    'reads no relations for a %s post, whose reads are refused',
    state => {
      mockRelatedAside.mockClear()

      render(
        <PostDetailAside
          t={t}
          post={{ ...basePost, created_by: undefined }}
          authorAside={null}
          communityReviewState={state}
        />,
      )

      expect(mockRelatedAside).not.toHaveBeenCalled()
    },
  )
})
