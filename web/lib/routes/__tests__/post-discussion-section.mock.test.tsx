import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { renderPostDiscussion } from '../post-discussion-section'
import { renderPostComments } from '../post-comments-section'
import { getTranslations } from '@/lib/i18n/get-translations'
import { basePost } from '@/test-helpers/lib/routes/post-detail-fixtures'

vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: vi.fn<VitestLooseMock>(async () => 'en-US'),
}))
vi.mock(import('../post-comments-section'), () => ({
  renderPostComments: vi.fn<VitestLooseMock>(async () => null),
}))
vi.mock(
  import('@/components/posts/post-detail-tabs'),
  () =>
    ({
      PostDetailTabs: () => <div data-testid='post-detail-tabs' />,
    }) as unknown as typeof import('@/components/posts/post-detail-tabs'),
)

async function renderDiscussion(
  currentUser: { id: string; roles: string[] } | null,
  capped = false,
) {
  render(
    await renderPostDiscussion(
      {
        id: 'post-1',
        post: basePost as never,
        slug: 'review',
        comments: Promise.resolve({} as never),
        communityReviewState: undefined,
      },
      {
        currentUser: currentUser as never,
        t: await getTranslations(),
        metrics: { count: { descendants: 1000 }, count_capped: { descendants: capped } } as never,
      },
    ),
  )
  return vi.mocked(renderPostComments).mock.lastCall?.[6]
}

describe('renderPostDiscussion comments heading', () => {
  it('carries the comment count when Comments would be the only tab', async () => {
    await expect(renderDiscussion(null)).resolves.toBe('Comments (1,000)')
  })

  it('shows a capped comment count as a minimum', async () => {
    await expect(renderDiscussion(null, true)).resolves.toBe('Comments (1K+)')
  })

  it('is left alone for a viewer who gets the tab bar', async () => {
    await expect(renderDiscussion({ id: 'viewer', roles: [] })).resolves.toBeUndefined()
    expect(screen.getByTestId('post-detail-tabs')).toBeInTheDocument()
  })
})
