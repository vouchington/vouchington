import { ProfileBlockContext } from '../profile-block-context'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { RequestSection } from '@/components/shared/request-section'
import '@/test-helpers/i18n/mock-json-messages'
import { getPosts } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { captureException } from '@sentry/nextjs'
import { renderToStaticMarkup } from 'react-dom/server'
import { UserDetailLayout } from '../user-detail-layout'
import { getTranslations } from '@/lib/i18n/get-translations'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock(import('next/navigation'), async original => ({
  ...(await original()),
  useRouter: navMockModule.useRouter,
}))

vi.mock(import('@sentry/nextjs'), () => ({ captureException: vi.fn<VitestLooseMock>() }))
vi.mock(import('../render-user-asides'), () => ({ renderUserAsides: () => <div /> }))
vi.mock(import('../user-actions-aside'), () => ({ UserActionsAside: () => null }))
vi.mock(import('../user-profile-header'), () => ({ UserProfileHeader: () => <h1>Alice</h1> }))
vi.mock(import('../user-profile-tabs'), () => ({ UserProfileTabs: () => <nav>Posts</nav> }))
vi.mock(import('@/components/ui/breadcrumb'), () => ({ Breadcrumbs: () => null }))
vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}))

const { mockPostList, emptyPage } = vi.hoisted(() => ({
  emptyPage: {
    results: [],
    posts: {},
    posts_metrics: {},
    page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
  },
  mockPostList: vi.fn<VitestLooseMock>(() => <div data-testid='post-list' />),
}))

vi.mock(import('@/lib/api/server'), () => ({
  getPosts: vi.fn<VitestLooseMock>(() => Promise.resolve(emptyPage)),
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>(() => Promise.resolve(null)),
}))
vi.mock(import('@/lib/permissions/can-see-downvotes'), () => ({
  canCurrentUserSeeDownvotes: vi.fn<VitestLooseMock>(() => false),
}))
vi.mock(import('@/components/posts/post-list'), () => ({
  PostList: mockPostList,
}))

vi.mock(import('@/components/posts/post-time-range-select'), () => ({
  PostTimeRangeSelect: () => <div data-testid='time-range-select' />,
}))

import { renderUserPostsPage } from '../user-posts-page'

const blocked = { userId: 'alice', blocked: true, setBlocked: vi.fn<(active: boolean) => void>() }

describe('renderUserPostsPage', () => {
  it('renders PostList with all post types when postTypes is undefined (All posts)', async () => {
    const result = await renderUserPostsPage({ idOrUsername: 'alice' })
    render(result as React.ReactElement)
    expect(screen.getByTestId('post-list')).toBeInTheDocument()
    expect(mockPostList).toHaveBeenCalledWith(
      expect.objectContaining({
        nextPageParams: expect.objectContaining({ post_types: 'review,discussion,comment' }),
      }),
      undefined,
    )
  })

  it('shows the time range dropdown and forwards a supported range to the API', async () => {
    const result = await renderUserPostsPage({ idOrUsername: 'alice', timeRange: '1y' })
    render(result as React.ReactElement)
    expect(screen.getByTestId('time-range-select')).toBeInTheDocument()
    expect(mockPostList).toHaveBeenCalledWith(
      expect.objectContaining({
        nextPageParams: expect.objectContaining({ time_range: '1y' }),
      }),
      undefined,
    )
  })

  it('renders PostList scoped to a specific postType', async () => {
    const result = await renderUserPostsPage({ idOrUsername: 'alice', postTypes: 'review' })
    render(result as React.ReactElement)
    expect(screen.getByTestId('post-list')).toBeInTheDocument()
    expect(mockPostList).toHaveBeenCalledWith(
      expect.objectContaining({
        nextPageParams: expect.objectContaining({ post_types: 'review' }),
      }),
      undefined,
    )
  })

  it('starts posts alongside auth and renders the profile shell while posts are pending', async () => {
    const posts = Promise.withResolvers<Awaited<ReturnType<typeof getPosts>>>()
    vi.mocked(getPosts).mockClear().mockReturnValueOnce(posts.promise)
    const viewer = Promise.withResolvers<{ id: string }>()
    vi.mocked(getCurrentUser, { partial: true }).mockReturnValueOnce(viewer.promise)
    const page = renderUserPostsPage({ idOrUsername: 'alice' })
    expect(getPosts).toHaveBeenCalledOnce()
    viewer.resolve({ id: 'viewer' })
    const body = await page
    const html = renderToStaticMarkup(
      <UserDetailLayout
        t={await getTranslations()}
        user={
          { id: 'alice', username: 'alice' } as React.ComponentProps<
            typeof UserDetailLayout
          >['user']
        }
        deletedUserLabel='Deleted'
        profileLinks={[]}
        blueskyAccount={null}
        breadcrumbItems={[]}
        viewer={{ isOwner: false, isAdmin: false }}
        asides={{ isVisible: true, canCreateTrustSignal: true, canManageUserTags: true }}
      >
        {body}
      </UserDetailLayout>,
    )
    expect(html).toContain('<h1>Alice</h1>')
    expect(html).toContain('<nav>Posts</nav>')
    expect(html).toContain('time-range-select')
    expect(html).not.toContain('post-list')
    posts.resolve(emptyPage)
  })

  it('propagates signed-out post failures without a second report', async () => {
    const posts = Promise.withResolvers<Awaited<ReturnType<typeof getPosts>>>()
    vi.mocked(getPosts).mockReturnValueOnce(posts.promise)
    const page = renderUserPostsPage({ idOrUsername: 'alice' })
    const failure = new Error('posts failed')
    posts.reject(failure)
    await expect(page).rejects.toBe(failure)
    expect(captureException).not.toHaveBeenCalled()
  })

  it('reports signed-in post failures once and shows a translated alert in place', async () => {
    const failure = new Error('posts failed')
    vi.mocked(getPosts).mockRejectedValueOnce(failure)
    vi.mocked(getCurrentUser, { partial: true }).mockResolvedValueOnce({ id: 'viewer' })
    const page = await renderUserPostsPage({ idOrUsername: 'alice' })
    const section = page.props.children[1].props.children.props.children
    expect(section.type).toBe(RequestSection)
    render(await RequestSection(section.props))
    expect(screen.getByRole('alert')).toHaveTextContent(/something went wrong/i)
    expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
      tags: { context: 'profile-posts' },
    })
  })
  it.each([undefined, 'discussion', 'review', 'comment'] as const)(
    'replaces the %s list with an unblock action for the blocker',
    async postTypes => {
      const page = await renderUserPostsPage({ idOrUsername: 'alice', postTypes })
      render(<ProfileBlockContext.Provider value={blocked}>{page}</ProfileBlockContext.Provider>)
      expect(screen.getByRole('heading', { name: 'You blocked this person' })).toBeVisible()
      expect(screen.getByText('Their posts are hidden from you.')).toBeVisible()
      expect(screen.getByRole('button', { name: 'Unblock' })).toBeVisible()
      expect(screen.queryByTestId('post-list')).toBeNull()
    },
  )
})
