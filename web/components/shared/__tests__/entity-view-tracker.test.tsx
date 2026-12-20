import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import * as events from '@/lib/api/client/events'
import { EntityViewTracker } from '../entity-view-tracker'

describe('EntityViewTracker', () => {
  it('queues only the resolved entity on mount or navigation and renders nothing', () => {
    using queue = vi.spyOn(events, 'queueEvent').mockReturnValue(undefined)
    const { container, rerender } = render(
      <EntityViewTracker
        kind='topic'
        id='a'
      />,
    )
    rerender(
      <EntityViewTracker
        kind='topic'
        id='a'
      />,
    )
    rerender(
      <EntityViewTracker
        kind='topic'
        id='b'
      />,
    )
    rerender(
      <EntityViewTracker
        kind='post'
        id='b'
      />,
    )
    rerender(
      <EntityViewTracker
        kind='user'
        id='c'
      />,
    )
    expect(container.firstChild).toBeNull()
    expect(queue.mock.calls).toEqual([
      [{ type: 'page_view', page_kind: 'topic', page_id: 'a' }],
      [{ type: 'page_view', page_kind: 'topic', page_id: 'b' }],
      [{ type: 'page_view', page_kind: 'post', page_id: 'b' }],
      [{ type: 'page_view', page_kind: 'user', page_id: 'c' }],
    ])
  })
})
