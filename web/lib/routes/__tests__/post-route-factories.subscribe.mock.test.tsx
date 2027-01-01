import {
  basePost,
  basePostResponse,
  emptyDescendants,
} from '@/test-helpers/lib/routes/post-detail-fixtures'
import '@/test-helpers/i18n/mock-json-messages'
import '@/test-helpers/components/shared/markdown-highlighter.mock-support'
import '@/test-helpers/lib/routes/post-route-seo.mock-support'
import { screen } from '@testing-library/react'
import { renderToReadableStream } from 'react-dom/server.node'
import { describe, expect, it, vi } from 'vitest'
import { createPostDetailPage } from '../post-route-factories'
import { getPost, getPostDescendants } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { AuthContext } from '@/lib/auth/context'

vi.mock(
  import('@/components/posts/post-detail-aside'),
  () =>
    ({
      PostDetailAside: () => null,
    }) as unknown as typeof import('@/components/posts/post-detail-aside'),
)
vi.mock(
  import('@/components/posts/post-comments'),
  () =>
    ({ PostComments: () => null }) as unknown as typeof import('@/components/posts/post-comments'),
)
vi.mock(
  import('@/components/posts/post-detail-images'),
  () =>
    ({
      PostDetailImages: () => null,
    }) as unknown as typeof import('@/components/posts/post-detail-images'),
)
vi.mock(
  import('@/components/tags/manage-post-tags'),
  () =>
    ({
      ManagePostTags: () => null,
    }) as unknown as typeof import('@/components/tags/manage-post-tags'),
)
vi.mock(import('@sentry/nextjs'), () => ({ captureException: vi.fn<VitestLooseMock>() }))
vi.mock(import('next/navigation'), () => ({ notFound: vi.fn<() => never>() }))
// The action row's own test covers its Subscribe button; this stub shows what the route sends it.
vi.mock(
  import('@/components/posts/post-detail-actions'),
  () =>
    ({
      PostDetailActions: ({
        initialSubscribed,
        readAction,
      }: {
        initialSubscribed?: boolean
        readAction?: React.ReactNode
      }) => (
        <>
          <button
            type='button'
            aria-pressed={initialSubscribed}
          >
            Subscribe
          </button>
          {readAction}
        </>
      ),
    }) as unknown as typeof import('@/components/posts/post-detail-actions'),
)
vi.mock(import('@/components/posts/post-detail-overflow-menu'), () => ({
  PostDetailOverflowMenu: () => null,
}))
vi.mock(
  import('@/components/posts/post-proof-controls'),
  () =>
    ({
      PostProofControls: () => null,
    }) as unknown as typeof import('@/components/posts/post-proof-controls'),
)
vi.mock(import('@/lib/api/server'), () => ({
  getPost: vi.fn<VitestLooseMock>(),
  getPostDescendants: vi.fn<VitestLooseMock>(),
}))
vi.mock(
  import('@/components/page-with-aside'),
  () =>
    ({
      PageWithAside: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    }) as unknown as typeof import('@/components/page-with-aside'),
)
// The breadcrumb bar is not under test.
vi.mock(
  import('@/components/ui/breadcrumb'),
  () => ({ Breadcrumbs: () => null }) as unknown as typeof import('@/components/ui/breadcrumb'),
)

describe('post detail route bookmark state', () => {
  it.each([
    ['subscribed', { [basePost.id]: { subscribe: true } }, 'true', false],
    ['read only', { [basePost.id]: { read: true } }, 'false', true],
    ['absent', undefined, 'false', false],
  ])(
    'seeds the viewer controls when the bookmark map is %s',
    async (_case, bookmarks, active, read) => {
      vi.mocked(getPost).mockResolvedValue({ ...basePostResponse, bookmarks } as never)
      vi.mocked(getPostDescendants).mockResolvedValue(emptyDescendants as never)
      vi.mocked(getCurrentUser).mockResolvedValue({ id: 'viewer', roles: [] } as never)
      const { default: Page } = createPostDetailPage('review', 'review')

      // The detail body is an async server component, so it needs the server renderer.
      const stream = await renderToReadableStream(
        <AuthContext
          value={{
            currentUser: { id: 'viewer', roles: [], account_type: null },
            isAuthenticated: true,
          }}
        >
          {await Page({ params: Promise.resolve({ id: basePost.id }) })}
        </AuthContext>,
      )
      await stream.allReady
      document.body.innerHTML = await new Response(stream).text()

      expect(screen.getByRole('button', { name: 'Subscribe' })).toHaveAttribute(
        'aria-pressed',
        active,
      )
      expect(screen.queryByRole('button', { name: 'Mark unread' }) !== null).toBe(read)
    },
  )
})
