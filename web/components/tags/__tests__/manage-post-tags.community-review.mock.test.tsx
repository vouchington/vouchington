import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { defaultTranslator } from '@/test-helpers/i18n/default-translator'
import type { PostResponseBody } from '@/types/api-responses'
import { basePostResponse } from '@/test-helpers/lib/routes/post-detail-fixtures'
import { ManagePostTags } from '../manage-post-tags'

vi.mock(
  import('@/components/posts/post-detail'),
  () =>
    ({
      PostDetail: () => null,
    }) as unknown as typeof import('@/components/posts/post-detail'),
)
vi.mock(
  import('@/components/posts/post-detail-aside'),
  () =>
    ({
      PostDetailAside: () => null,
    }) as unknown as typeof import('@/components/posts/post-detail-aside'),
)
vi.mock(
  import('@/components/posts/post-detail-tabs'),
  () =>
    ({
      PostDetailTabs: ({ commentCount }: { commentCount: number | null }) => (
        <div data-testid='post-detail-tabs'>{commentCount === null ? 'none' : commentCount}</div>
      ),
    }) as unknown as typeof import('@/components/posts/post-detail-tabs'),
)
vi.mock(
  import('../manage-tags-tabs'),
  () =>
    ({
      ManageTagsTabs: () => null,
    }) as unknown as typeof import('../manage-tags-tabs'),
)
vi.mock(
  import('@/components/aside-column'),
  () =>
    ({
      AsideColumn: () => null,
    }) as unknown as typeof import('@/components/aside-column'),
)
vi.mock(
  import('@/components/aside-drawer'),
  () =>
    ({
      AsideDrawer: () => null,
    }) as unknown as typeof import('@/components/aside-drawer'),
)
vi.mock(
  import('@/components/ui/breadcrumb'),
  () =>
    ({
      Breadcrumbs: () => null,
    }) as unknown as typeof import('@/components/ui/breadcrumb'),
)

vi.mock(
  import('@/components/seo/anonymous-structured-data-script'),
  () =>
    ({
      AnonymousStructuredDataScript: () => null,
    }) as unknown as typeof import('@/components/seo/anonymous-structured-data-script'),
)

describe('tags page tabs', () => {
  it.each([
    [undefined, '1000'],
    ['pending_approval', 'none'],
    ['automod_held', 'none'],
  ] as const)('with review state %s hand the tabs a %s comment count', (state, count) => {
    render(
      <ManagePostTags
        t={defaultTranslator}
        postData={
          { ...basePostResponse, community_review_state: state } as unknown as PostResponseBody
        }
        hideDownCount={false}
        slug='review'
        objectType='topic'
      />,
    )

    expect(screen.getByTestId('post-detail-tabs')).toHaveTextContent(count)
  })
})
