import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import type { Topic } from '@/types/topics'
import type { TopicsListResponseBody } from '@/types/api-responses'

const { mockGetPaginatedPage, mockUnbookmark } = vi.hoisted(() => ({
  mockUnbookmark: vi.fn<VitestLooseMock>(),
  mockGetPaginatedPage: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/client/bookmarks'), async importOriginal => ({
  ...(await importOriginal()),
  unbookmarkEntity: mockUnbookmark,
}))
vi.mock(import('@/lib/api/client'), () => ({ getPaginatedPage: mockGetPaginatedPage }))
vi.mock(
  import('@/components/topics/topic-card'),
  () =>
    ({
      TopicCard: ({ topic }: { topic: { id: string } }) => (
        <div data-testid={`topic-${topic.id}`} />
      ),
    }) as unknown as typeof import('@/components/topics/topic-card'),
)

import { PaginatedUserTopicList } from '../paginated-user-topic-list'

const terminalPageInfo = { has_next_page: false, start_cursor: null, end_cursor: null }

function makeTopic(id: string): Topic {
  return {
    __entity_type: 'topic',
    id,
    name: id,
    slug: id,
    markdown: '',
    aliases: [],
    topic_type: 'card',
    is_noindexed: false,
    should_allow_reviews: true,
    created_at: '2026-01-01T00:00:00Z',
    logo_image_id: null,
    hero_image_id: null,
    rewards_program_id: null,
    referral_program_id: null,
    created_by: {
      account_type: null,
      id: 'user-1',
      display_name: 'User',
      display_name_url_id: 'user',
    },
    updated_by: {
      account_type: null,
      id: 'user-1',
      display_name: 'User',
      display_name_url_id: 'user',
    },
  }
}

function makePage(results: Topic[], endCursor: string | null): TopicsListResponseBody {
  return {
    results,
    page_info: endCursor
      ? { has_next_page: true, start_cursor: 'start', end_cursor: endCursor }
      : terminalPageInfo,
  }
}

describe('user relation pagination', () => {
  beforeEach(() => mockGetPaginatedPage.mockReset())

  it('appends and deduplicates topic pages', async () => {
    mockGetPaginatedPage.mockResolvedValue(
      makePage([makeTopic('topic-a'), makeTopic('topic-b')], null),
    )
    render(
      <PaginatedUserTopicList
        initialData={makePage([makeTopic('topic-a')], 'cursor-1')}
        endpoint='/api/v1/users/user-1/topics/following'
        emptyTitle='No topics'
        emptyDescription='Nothing here.'
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(screen.getAllByTestId(/^topic-/)).toHaveLength(2))
    expect(mockGetPaginatedPage).toHaveBeenCalledWith('/api/v1/users/user-1/topics/following', {
      after: 'cursor-1',
    })
  })

  it('preserves rows and retries the same cursor after a continuation failure', async () => {
    mockGetPaginatedPage
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(makePage([makeTopic('topic-b')], null))
    render(
      <PaginatedUserTopicList
        initialData={makePage([makeTopic('topic-a')], 'cursor-retry')}
        endpoint='/api/v1/users/user-1/topics/following'
        emptyTitle='No topics'
        emptyDescription='Nothing here.'
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible())
    expect(screen.getByTestId('topic-topic-a')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.getByTestId('topic-topic-b')).toBeVisible())
    expect(mockGetPaginatedPage).toHaveBeenNthCalledWith(
      2,
      '/api/v1/users/user-1/topics/following',
      { after: 'cursor-retry' },
    )
  })

  it('keeps the focus in the list when its rows are removed', async () => {
    mockUnbookmark.mockResolvedValue(undefined)
    render(
      <PaginatedUserTopicList
        initialData={makePage(
          [makeTopic('topic-a'), makeTopic('topic-b'), makeTopic('topic-c')],
          null,
        )}
        endpoint='/api/v1/users/user-1/topics/following'
        emptyTitle='No topics'
        emptyDescription='Nothing here.'
        relationAction={{
          entityType: 'topic',
          predicate: 'follow',
          activeLabel: 'extracted.userProfileCollections.postsTopics.saved_b5c120b3',
          inactiveLabel: 'extracted.userProfileCollections.postsTopics.save_1509f561',
          errorLabel: 'extracted.userProfileCollections.postsTopics.savedPost_f7486726',
        }}
      />,
    )
    const row = (id: string) => screen.getByTestId(`topic-${id}`).parentElement!
    async function removeRow(id: string) {
      const button = within(row(id)).getByRole('button')
      button.focus()
      fireEvent.click(button)
      await waitFor(() => expect(screen.queryByTestId(`topic-${id}`)).toBeNull())
    }

    await removeRow('topic-b')
    await waitFor(() => expect(row('topic-c')).toHaveFocus())
    await removeRow('topic-c')
    await waitFor(() => expect(row('topic-a')).toHaveFocus())
    await removeRow('topic-a')
    await waitFor(() => expect(document.body).not.toHaveFocus())
    expect(document.activeElement).toHaveTextContent('No topics')
  })
})
