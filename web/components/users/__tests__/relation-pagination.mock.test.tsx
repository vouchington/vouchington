import '@/test-helpers/i18n/mock-json-messages'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { navMockModule, createNavMock } from '@/test-helpers/next-navigation-mock'
import { RssFeedActionSlot } from '@/components/sources/rss-feed-action-slot'
import { USER_RELATION_ACTIONS } from '../user-relation-actions'
import {
  UserSavedRssFeedItemsRoute,
  UserCommunityRelationRoute,
  UserHostnameRelationRoute,
  UserRssFeedRelationRoute,
  UserTopicRelationRoute,
  UserUrlRelationRoute,
} from '../user-relation-route-pages'

const { first, next, owner } = vi.hoisted(() => ({
  first: vi.fn<VitestLooseMock>(),
  next: vi.fn<VitestLooseMock>(),
  owner: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/server'), () => ({
  getUserRssFeedItemsCollection: first,
  getUserCommunitiesCollection: first,
  getUserHostnamesCollection: first,
  getUserRssFeedsCollection: first,
  getUserUrlsCollection: first,
  getUserTopicsCollection: first,
}))
vi.mock(import('@/lib/api/client'), () => ({ getPaginatedPage: next }))
vi.mock(import('../user-relation-owner-action'), () => ({ getOwnerRelationAction: owner }))
vi.mock(import('@/components/shared/empty-state'), () => ({
  EmptyState: () => <p>Nothing here</p>,
}))
vi.mock(import('@/components/shared/entity-bookmark-button'), () => ({
  EntityBookmarkButton: ({ entityId, onChange }) => (
    <button
      type='button'
      onClick={() => onChange?.(false)}
    >
      Remove {entityId}
    </button>
  ),
}))
vi.mock(import('@/components/shared/follow-button'), () => ({
  FollowButton: () => <span hidden />,
}))
vi.mock(import('@/components/sources/rss-feed-list-item'), () => ({
  RssFeedListItem: ({ feed, action }) => (
    <>
      <span>{feed.id}</span>
      {action?.kind === 'relation' && (
        <RssFeedActionSlot
          feed={feed}
          action={action}
          isFollowing={false}
          isFollowingTopic={false}
        />
      )}
    </>
  ),
}))
vi.mock(import('@/components/topics/topic-card'), () => ({
  TopicCard: ({ topic }) => <span>{topic.id}</span>,
}))
vi.mock(import('@/components/communities/community-card'), () => ({
  CommunityCard: ({ community }) => <span>{community.name}</span>,
}))
vi.mock(import('@/components/domains/hostname-list-item'), () => ({
  HostnameListItem: ({ hostname }) => <span>{hostname.id}</span>,
}))

vi.mock(import('@/components/feed/news-item-card'), () => ({
  NewsItemCard: ({ item }) => <span>{item.id}</span>,
}))
vi.mock(import('@/components/rss-feed-items/rss-feed-item-modal'), () => ({
  RssFeedItemModal: vi.fn<VitestLooseMock>(() => null),
}))
function page(ids: string[], more = false) {
  return {
    results: ids.map(id => ({ id, name: id, url: id, topic: { id } })),
    page_info: { has_next_page: more, end_cursor: more ? 'cursor' : null, start_cursor: null },
    topic_elections: {},
    hostname_elections: {},
  }
}
const idOrUsername = 'a/b'
const actions = USER_RELATION_ACTIONS
const routes = [
  {
    path: 'rss-feed-items/saved',
    route: () => UserSavedRssFeedItemsRoute({ idOrUsername, searchParams: {} }),
  },
  { path: 'urls/saved', route: () => UserUrlRelationRoute({ idOrUsername }) },
  {
    path: 'domains/blocked',
    route: () => UserHostnameRelationRoute({ idOrUsername, listType: 'blocked' }),
  },
  {
    path: 'communities/saved',
    route: () =>
      UserCommunityRelationRoute({
        idOrUsername,
        listType: 'saved',
        relationAction: actions.community.saved,
      }),
  },
  {
    path: 'rss-feeds/muted',
    route: () => UserRssFeedRelationRoute({ idOrUsername, listType: 'muted', feedType: 'podcast' }),
  },
  {
    path: 'topics/muted',
    route: () =>
      UserTopicRelationRoute({
        idOrUsername,
        listType: 'muted',
        relationAction: actions.topic.muted,
        emptyTitle: 'Empty',
        emptyDescription: 'None',
      }),
  },
]
describe.each(routes)('$path', ({ path, route }) => {
  beforeEach(() => {
    vi.clearAllMocks()
    owner.mockImplementation((_user, config) => config)
    next.mockResolvedValue(page(['older', 'oldest']))
  })
  it('keeps loaded rows after removing a second-page relation and refreshing', async () => {
    first.mockResolvedValue(page(['newest'], true))
    const view = render(await route())
    fireEvent.click(screen.getByRole('button', { name: /load more/i }))
    expect(await screen.findByText('older')).toBeInTheDocument()
    expect(next).toHaveBeenCalledWith(`/api/v1/users/a%2Fb/${path}`, {
      after: 'cursor',
      ...(path === 'rss-feeds/muted' ? { feed_type: 'podcast' } : {}),
    })
    fireEvent.click(screen.getByText('Remove older'))
    expect(createNavMock().refresh).toHaveBeenCalledOnce()
    first.mockResolvedValue(page(['newest'], true))
    view.rerender(await route())
    expect(screen.queryByText('older')).toBeNull()
    expect(screen.getByText('newest')).toBeInTheDocument()
    expect(screen.getByText('oldest')).toBeInTheDocument()
  })
  it('keeps older rows when a first-page removal moves the cursor', async () => {
    first.mockResolvedValue(page(['newest'], true))
    const second = page(['older', 'oldest'], true)
    second.page_info.end_cursor = 'second'
    next.mockResolvedValueOnce(second)
    const view = render(await route())
    fireEvent.click(screen.getByRole('button', { name: /load more/i }))
    expect(await screen.findByText('oldest')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Remove newest'))
    const refreshed = page(['older'], true)
    refreshed.page_info.end_cursor = 'shifted'
    first.mockResolvedValue(refreshed)
    next.mockResolvedValue(page(['earliest']))
    view.rerender(await route())
    expect(screen.getByText('oldest')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /load more/i }))
    expect(await screen.findByText('earliest')).toBeInTheDocument()
    expect(next).toHaveBeenLastCalledWith(
      `/api/v1/users/a%2Fb/${path}`,
      expect.objectContaining({ after: 'second' }),
    )
    expect(screen.queryByText('newest')).toBeNull()
    expect(screen.getByText('older')).toBeInTheDocument()
    expect(screen.getByText('oldest')).toBeInTheDocument()
  })
  it('continues past an empty page without owner controls', async () => {
    owner.mockResolvedValue(undefined)
    first.mockResolvedValue(page([], true))
    render(await route())
    expect(screen.queryByText('Nothing here')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /load more/i }))
    expect(await screen.findByText('oldest')).toBeInTheDocument()
    expect(screen.queryByText(/Remove/)).toBeNull()
  })
  it('shows an empty state only at the end', async () => {
    first.mockResolvedValue(page([]))
    render(await route())
    expect(screen.getByText('Nothing here')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /load more/i })).toBeNull()
  })
})
