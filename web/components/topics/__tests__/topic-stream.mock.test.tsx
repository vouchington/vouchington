import { notFound, redirect } from 'next/navigation'
import { RequestSection } from '@/components/shared/request-section'
import '@/test-helpers/i18n/mock-json-messages'
import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { captureException } from '@sentry/nextjs'
import { ApiError } from '@vouchington/api-client'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { TopicRouteSources } from '../topic-route-sources'
import { getHostnames } from '@/lib/api/server/hostnames'
import type { RssFeedsListResponseBody } from '@/types/api-responses'
import { getPosts, getTopicExperienceSummary } from '@/lib/api/server'
import { makeAsideUser } from '@/test-helpers/aside-user'
import { makeTopic } from '@/test-helpers/api-responses/topics'
import { TopicDetailHeader } from '../topic-detail-header'
import { renderTopicPostsPage } from '../topic-posts-page'
import { renderTopicExperiencesPage } from '../topic-experiences-page'
import { observeSectionRequest, sectionError } from '@/components/shared/stream-section'
import { getTranslations } from '@/lib/i18n/get-translations'

vi.mock(import('@/lib/api/server/hostnames'), () => ({ getHostnames: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/components/shared/follow-button'), () => ({ FollowButton: () => null }))
vi.mock(import('@sentry/nextjs'), () => ({ captureException: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/api/server'), () => ({
  getPosts: vi.fn<VitestLooseMock>(),
  getTopicExperienceSummary: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/components/posts/post-filters'), () => ({
  PostFilters: () => <div>Post filters</div>,
}))
vi.mock(import('@/components/posts/post-list'), () => ({ PostList: () => <div>Posts loaded</div> }))
vi.mock(import('@/lib/auth/context'), () => ({
  useAuth: vi.fn<VitestLooseMock>(() => ({ currentUser: makeAsideUser() })),
}))
vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: vi.fn<VitestLooseMock>(async () => 'en'),
}))

describe('topic list streaming', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getCurrentUser, { partial: true }).mockResolvedValue(makeAsideUser())
  })
  it('sends the heading and filters while posts are pending', async () => {
    const posts = Promise.withResolvers<Awaited<ReturnType<typeof getPosts>>>()
    vi.mocked(getPosts).mockReturnValue(posts.promise)
    const topic = makeTopic({ name: 'Groceries' })
    const list = await renderTopicPostsPage({ id: topic.id, stream: true })
    const html = renderToString(
      <>
        <TopicDetailHeader topic={topic} />
        {list}
      </>,
    )
    expect(html).toContain('Groceries')
    expect(html).toContain('Post filters')
    expect(html).not.toContain('Posts loaded')
    expect(getPosts).toHaveBeenCalledOnce()
    posts.reject(new Error('unavailable'))
    await posts.promise.catch(() => undefined)
  })
  it('starts both experience requests before viewer resolution', async () => {
    const viewer = Promise.withResolvers<null>()
    vi.mocked(getCurrentUser).mockReturnValue(viewer.promise)
    vi.mocked(getPosts, { partial: true }).mockResolvedValue({ results: [] })
    vi.mocked(getTopicExperienceSummary, { partial: true }).mockResolvedValue({
      outcome_counts: {},
      free_form_count: 0,
    })
    const page = renderTopicExperiencesPage({ id: 'canonical', slug: 'groceries', stream: true })
    expect(getPosts).toHaveBeenCalledWith({
      searchParams: expect.objectContaining({ experience_topic: 'canonical' }),
    })
    expect(getTopicExperienceSummary).toHaveBeenCalledWith('groceries')
    viewer.resolve(null)
    await page
  })
  it('awaits posts for a signed-out viewer', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null)
    const started = Promise.withResolvers<void>()
    const posts = Promise.withResolvers<Awaited<ReturnType<typeof getPosts>>>()
    vi.mocked(getPosts).mockImplementation(() => {
      started.resolve()
      return posts.promise
    })
    const error = new Error('signed out')
    const page = renderTopicPostsPage({ id: 'canonical', stream: true })
    await Promise.all([
      expect(page).rejects.toBe(error),
      started.promise.then(() => posts.reject(error)),
    ])
  })
  it('starts hostnames before feeds settle and contains a failure in the sources card', async () => {
    const t = await getTranslations()
    const feeds = Promise.withResolvers<RssFeedsListResponseBody>()
    const err = new Error('hostname read failed')
    vi.mocked(getHostnames).mockRejectedValue(err)
    const section = TopicRouteSources({
      topicId: 'canonical',
      rssFeeds: feeds.promise,
      stream: true,
      t,
    })
    expect(getHostnames).toHaveBeenCalledWith({
      searchParams: { topic: 'canonical', include_descendants: true, limit: 6 },
    })
    const html = renderToString(await section)
    expect(html).toContain('role="alert"')
    expect(html).toContain(t('extracted.app.error.somethingWentWrong_ab827e3f'))
    expect(captureException).toHaveBeenCalledExactlyOnceWith(err, {
      tags: { context: 'topic-hostnames' },
    })
  })
  it.each([notFound, () => redirect('/login')])(
    'propagates Next routing signal %s without reporting it',
    async interrupt => {
      const request = Promise.resolve().then(() => interrupt())
      observeSectionRequest(request, 'routing')
      const signal = await request.catch((err: unknown) => err)
      await expect(RequestSection({ request, render: () => null, error: 'failed' })).rejects.toBe(
        signal,
      )
      expect(captureException).not.toHaveBeenCalled()
    },
  )

  // The API client gives these Next's notFound digest, which must not turn the page into a 404.
  it.each([401, 403, 404])('renders the error node for an API %i', async status => {
    const request = Promise.reject(new ApiError('unavailable', status))

    await expect(RequestSection({ request, render: () => null, error: 'failed' })).resolves.toBe(
      'failed',
    )
  })

  it('reports a rejected request once and renders a translated alert', async () => {
    const error = new Error('unavailable')
    const request = Promise.reject(error)
    observeSectionRequest(request, 'topic-posts')
    const t = await getTranslations()
    const result = await RequestSection({ request, render: () => null, error: sectionError(t) })
    expect(renderToString(result)).toContain(t('extracted.app.error.somethingWentWrong_ab827e3f'))
    expect(captureException).toHaveBeenCalledExactlyOnceWith(error, {
      tags: { context: 'topic-posts' },
    })
  })
})
