import '@/test-helpers/i18n/mock-json-messages'
import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetCurrentUser, mockRedirect, mockHeaders } = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockRedirect: vi.fn<VitestLooseMock>((path: string) => {
    throw new Error(`redirect:${path}`)
  }),
  mockHeaders: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () => ({ redirect: mockRedirect }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('next/headers'), () => ({ headers: mockHeaders }))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockGetCurrentUser }))
vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}))
vi.mock(
  import('@/components/asides/posts-discovery-aside'),
  () =>
    ({
      PostsDiscoveryAside: () => null,
    }) as unknown as typeof import('@/components/asides/posts-discovery-aside'),
)
vi.mock(import('@/components/shared/path-breadcrumbs'), () => ({
  PathBreadcrumbs: ({ title }: { title: string }) => <nav aria-label='breadcrumb'>{title}</nav>,
}))
vi.mock(import('@/components/posts/post-form'), () => ({
  PostForm: ({ postType }: { postType: string }) => <div data-testid='post-form'>{postType}</div>,
}))

import CreateArticlePage from '../articles/create/page'
import CreateBlogPostPage from '../blog/create/page'

describe.each([
  {
    Page: CreateArticlePage,
    path: '/articles/create',
    title: 'New Article',
    postType: 'article',
  },
  {
    Page: CreateBlogPostPage,
    path: '/blog/create',
    title: 'New Blog Post',
    postType: 'blog_post',
  },
])('$path', ({ Page, path, title, postType }) => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockHeaders.mockResolvedValue(new Headers({ 'x-pathname': path }))
  })

  it('sends a signed-out visitor to sign-in and back', async () => {
    mockGetCurrentUser.mockResolvedValue(null)
    await expect(Page()).rejects.toThrow(`redirect:/login?next=${encodeURIComponent(path)}`)
  })

  it('sends a member who is not an administrator to the home page', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1', roles: [] })
    await expect(Page()).rejects.toThrow(/^redirect:\/$/)
  })

  it('shows an administrator the breadcrumbs, title and form', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1', roles: ['administrator'] })
    render(await Page())
    expect(screen.getByRole('navigation', { name: 'breadcrumb' })).toHaveTextContent(title)
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
    expect(screen.getByTestId('post-form')).toHaveTextContent(postType)
  })
})
