import '@/test-helpers/components/shared/markdown-highlighter.mock-support'
import '@/test-helpers/components/news/card-menu-mocks.mock-support'
import { vi } from 'vitest'

export const cardViewer = vi.fn<() => { id: string } | null>(() => null)

vi.mock(import('@/lib/auth/context'), () => {
  const auth = () => {
    const currentUser = cardViewer()
    return { currentUser, isAuthenticated: !!currentUser }
  }
  return { useAuth: auth, useOptionalAuth: auth } as unknown as typeof import('@/lib/auth/context')
})
vi.mock(import('@/lib/reader-page-size'), () => ({
  readerPageSize: async inline => (inline ? 10 : 25),
}))
vi.mock(import('@/lib/api/server/hacker-news-config'), () => ({
  getHackerNewsConfig: vi.fn<VitestLooseMock>().mockResolvedValue({ references_visible: false }),
}))
vi.mock(import('@/components/rss-feed-items/rss-feed-item-modal'), () => ({
  RssFeedItemModal: vi.fn<VitestLooseMock>().mockReturnValue(null),
}))
vi.mock(import('@/components/feed/feed-view-toggle'), () => ({
  FeedViewToggle: ({ inline }) => <span>{inline ? 'Inline' : 'Cards'}</span>,
}))
vi.mock(import('@/lib/preferences/use-feed-style'), () => ({
  useFeedStyle: () => ({ feedStyle: 'summary' as const, setFeedStyle: vi.fn<() => void>() }),
}))
vi.mock(import('@/components/admin/admin-moderation-button'), () => ({ default: () => <div /> }))
vi.mock(import('@/components/rss-feed-items/stepped-rss-article'), () => ({
  RssArticle: () => <article />,
}))
