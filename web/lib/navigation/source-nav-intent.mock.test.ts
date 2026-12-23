import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadSourceNavIntent } from './source-nav-intent'

const { getTopicMock, getRssFeedsMock } = vi.hoisted(() => ({
  getTopicMock: vi.fn<VitestLooseMock>(),
  getRssFeedsMock: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server'), () => ({ getTopic: getTopicMock }) as never)
vi.mock(import('@/lib/api/server/rss-feeds'), () => ({ getRssFeeds: getRssFeedsMock }) as never)

const SOURCE = { topic: { id: 'topic-id', topic_type: 'rss_feed' } }

function feeds(own: object[], descendants: object[] = own) {
  getRssFeedsMock.mockImplementation(
    async ({ searchParams }: { searchParams: { include_descendants?: boolean } }) => ({
      results: searchParams.include_descendants ? descendants : own,
    }),
  )
}

describe('loadSourceNavIntent', () => {
  beforeEach(() => {
    getTopicMock.mockReset().mockResolvedValue(SOURCE)
    getRssFeedsMock.mockReset()
  })

  it.each([
    ['podcast', true, 'podcasts'],
    ['video', true, 'videos'],
    ['article', true, 'news'],
    ['mixed', true, 'web-search'],
    ['podcast', false, 'web-search'],
  ])('maps a %s feed (discoverable: %s) to %s', async (feedType, discoverable, intent) => {
    feeds([{ feed_type: feedType, is_discoverable: discoverable }])

    await expect(loadSourceNavIntent('/source/show/latest')).resolves.toEqual({
      pathname: '/source/show',
      intent,
    })
    expect(getTopicMock).toHaveBeenCalledWith('show')
  })

  it('falls back to a descendant feed when the source has none of its own', async () => {
    feeds([], [{ feed_type: 'video', is_discoverable: true }])

    await expect(loadSourceNavIntent('/source/show')).resolves.toMatchObject({ intent: 'videos' })
  })

  it.each(['/', '/sources', '/source', '/topic/show/latest'])(
    'reads nothing for %s',
    async pathname => {
      await expect(loadSourceNavIntent(pathname)).resolves.toBeNull()
      expect(getTopicMock).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['is missing', null],
    ['redirects', { ...SOURCE, topic_redirect: {} }],
    ['is not a source', { topic: { id: 'topic-id', topic_type: 'topic' } }],
  ])('leaves the section to the pathname when the topic %s', async (_case, topicData) => {
    getTopicMock.mockResolvedValue(topicData)

    await expect(loadSourceNavIntent('/source/show')).resolves.toBeNull()
    expect(getRssFeedsMock).not.toHaveBeenCalled()
  })

  it('leaves the section to the pathname when a read fails', async () => {
    getRssFeedsMock.mockRejectedValue(new Error('feeds unavailable'))

    await expect(loadSourceNavIntent('/source/show')).resolves.toBeNull()
  })
})
