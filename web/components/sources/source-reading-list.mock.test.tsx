import { render } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { queueEvent } from '@/lib/api/client/events'
import { setupInfiniteScrollObserverHarness } from '@/test-helpers/infinite-scroll-observer-harness'
import { SourceReadingList } from './source-reading-list'

vi.mock(import('@/lib/api/client/events'), () => ({ queueEvent: vi.fn<typeof queueEvent>() }))

describe('SourceReadingList', () => {
  const observer = setupInfiniteScrollObserverHarness()

  it('records a server-rendered row visible when hydration attaches the observer', () => {
    const list = (
      <SourceReadingList
        ids={['source']}
        queryKey='all'
      >
        <div>Channel</div>
      </SourceReadingList>
    )
    const container = document.createElement('div')
    container.innerHTML = renderToString(list)
    document.body.append(container)
    const row = container.querySelector('[data-pw="channels-list"] > div')!
    expect(observer.mockObserve).not.toHaveBeenCalled()
    render(list, { container, hydrate: true })
    expect(observer.mockObserve).toHaveBeenCalledExactlyOnceWith(row)
    observer.triggerIntersection(true, row)
    expect(queueEvent).toHaveBeenCalledExactlyOnceWith({
      type: 'impression',
      list_kind: 'sources',
      item_kind: 'rss_feed',
      item_id: 'source',
      position: 0,
    })
  })
})
