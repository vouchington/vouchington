import {
  basePost,
  basePostResponse,
  emptyDescendants,
} from '@/test-helpers/lib/routes/post-detail-fixtures'
import '@/test-helpers/i18n/mock-json-messages'
import '@/test-helpers/lib/routes/post-route-seo.mock-support'
import { within } from '@testing-library/react'
import { renderToReadableStream } from 'react-dom/server.node'
import { describe, expect, it, vi } from 'vitest'
import { createPostDetailPage } from '../post-route-factories'
import { getPost, getPostDescendants } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'

vi.mock(import('@sentry/nextjs'), () => ({ captureException: vi.fn<VitestLooseMock>() }))
vi.mock(import('next/navigation'), () => ({
  notFound: vi.fn<() => never>(),
  useRouter: (() => ({ push: vi.fn<VitestLooseMock>() })) as never,
}))
vi.mock(import('next/dynamic'), () => ({
  // The only lazy component in the action row is the bookmark button.
  default: (() => (props: { preset?: string; initialActive?: boolean }) => (
    <button
      type='button'
      aria-pressed={props.initialActive}
    >
      {props.preset}
    </button>
  )) as never,
}))
vi.mock(import('@/lib/auth/context'), () => ({
  useAuth: (() => ({ isAuthenticated: true })) as never,
}))
vi.mock(import('@/lib/api/server'), () => ({
  getPost: vi.fn<VitestLooseMock>(),
  getPostDescendants: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

// The row under test is the action row; the breadcrumb bar above it is not.
vi.mock(import('@/components/ui/breadcrumb'), () => ({ Breadcrumbs: () => null }))

describe('post detail route Subscribe state', () => {
  it.each([
    ['true', { [basePost.id]: { subscribe: true } }, 'true'],
    ['absent', undefined, 'false'],
  ])('seeds Subscribe when the bookmark map value is %s', async (_case, bookmarks, pressed) => {
    vi.mocked(getPost).mockResolvedValue({ ...basePostResponse, bookmarks } as never)
    vi.mocked(getPostDescendants).mockResolvedValue(emptyDescendants as never)
    vi.mocked(getCurrentUser).mockResolvedValue({ id: 'viewer', roles: [] } as never)
    const { default: Page } = createPostDetailPage('review', 'review')

    // The detail body is an async server component, so it needs the server renderer.
    const stream = await renderToReadableStream(
      await Page({ params: Promise.resolve({ id: basePost.id }) }),
    )
    await stream.allReady
    const html = document.createElement('div')
    html.innerHTML = await new Response(stream).text()

    expect(within(html).getByRole('button', { name: 'subscribe' })).toHaveAttribute(
      'aria-pressed',
      pressed,
    )
  })
})
