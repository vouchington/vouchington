import { render, screen } from '@testing-library/react'
import { type ContextType, useCallback, useRef } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TopicList } from '@/components/topics/topic-list'
import { AuthContext } from '@/lib/auth/context'
import { setupInfiniteScrollObserverHarness } from '@/test-helpers/infinite-scroll-observer-harness'
import type { TopicsResponseBody } from '@/types/api-responses'
import { queueEvent } from './events'
import { useReaderImpressions } from './reader-impression'

vi.mock(import('./events'), () => ({ queueEvent: vi.fn<typeof queueEvent>() }))

vi.mock(
  import('@/components/topics/topic-card'),
  () =>
    ({
      TopicCard: ({ topic }: { topic: { id: string } }) => <article>{topic.id}</article>,
    }) as unknown as typeof import('@/components/topics/topic-card'),
)

// The same shape as CommunityFeed: an optional pinned container ahead of the ordinary one.
function PinnedList({ pinned, rows }: { pinned: string[]; rows: string[] }) {
  const observe = useReaderImpressions({ list_kind: 'community_posts' }, 'post', 'query', [
    ...pinned,
    ...rows,
  ])
  // Held stable, as React Compiler would if it compiled the hook, so that ref re-attachment
  // cannot restore document order by accident.
  const first = useRef(observe)
  const ref = useCallback((root: HTMLElement | null) => first.current(root), [])
  return (
    <>
      {pinned.length > 0 && (
        <div ref={ref}>
          {pinned.map(id => (
            <p key={id}>{id}</p>
          ))}
        </div>
      )}
      <div ref={ref}>
        {rows.map(id => (
          <p key={id}>{id}</p>
        ))}
      </div>
    </>
  )
}

function topicPage(endCursor: string) {
  return {
    results: [{ id: 'topic-1' }],
    topics: { 'topic-1': { id: 'topic-1' } },
    topics_metrics: {},
    page_info: { has_next_page: true, end_cursor: endCursor, start_cursor: null },
  } as unknown as TopicsResponseBody
}

const signedIn = (id: string) =>
  ({ currentUser: { id } }) as unknown as ContextType<typeof AuthContext>
const FIRST_VIEWER = signedIn('viewer-1')
const SECOND_VIEWER = signedIn('viewer-2')

describe('useReaderImpressions', () => {
  const observer = setupInfiniteScrollObserverHarness()
  const see = (text: string) => observer.triggerIntersection(true, screen.getByText(text))

  beforeEach(() => {
    vi.mocked(queueEvent).mockClear()
  })

  it('keeps counted rows across a refresh and starts over for a new query or viewer', () => {
    const list = (cursor: string, sort: string, viewer = FIRST_VIEWER) => (
      <AuthContext.Provider value={viewer}>
        <TopicList
          data={topicPage(cursor)}
          impressions={{ list_kind: 'topics' }}
          nextPageEndpoint='/api/v1/topics'
          nextPageParams={{ sort }}
        />
      </AuthContext.Provider>
    )
    const { rerender } = render(list('cursor-1', 'new'))
    see('topic-1')

    rerender(list('cursor-2', 'new'))
    see('topic-1')
    expect(queueEvent).toHaveBeenCalledTimes(1)

    rerender(list('cursor-2', 'hot'))
    see('topic-1')
    expect(queueEvent).toHaveBeenCalledTimes(2)

    rerender(list('cursor-2', 'hot', SECOND_VIEWER))
    see('topic-1')
    expect(queueEvent).toHaveBeenCalledTimes(3)
  })

  it('gives each card its own ID and position after the first pin, including appended rows', () => {
    const { rerender } = render(
      <PinnedList
        pinned={[]}
        rows={['first', 'second']}
      />,
    )
    rerender(
      <PinnedList
        pinned={['pin']}
        rows={['first', 'second']}
      />,
    )
    see('pin')
    see('first')
    see('second')
    rerender(
      <PinnedList
        pinned={['pin']}
        rows={['first', 'second', 'third']}
      />,
    )
    see('third')

    expect(
      vi.mocked(queueEvent).mock.calls.map(([event]) => {
        const { item_id, position } = event as { item_id: string; position: number }
        return [item_id, position]
      }),
    ).toEqual([
      ['pin', 0],
      ['first', 1],
      ['second', 2],
      ['third', 3],
    ])
  })
})
