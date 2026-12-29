import { runInNewContext } from 'node:vm'
import { render, waitFor } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { queueEvent } from '@/lib/api/client/events'
import { IMPRESSION_BOOTSTRAP } from '@/lib/impression-bootstrap'
import { setupInfiniteScrollObserverHarness } from '@/test-helpers/infinite-scroll-observer-harness'
import { SourceReadingList } from './source-reading-list'

vi.mock(import('@/lib/api/client/events'), () => ({ queueEvent: vi.fn<typeof queueEvent>() }))

describe('SourceReadingList', () => {
  const observer = setupInfiniteScrollObserverHarness()

  it('keeps an impression that scrolled away before hydration', async () => {
    const original = window.IntersectionObserver
    window.IntersectionObserver = IntersectionObserver
    runInNewContext(IMPRESSION_BOOTSTRAP, {
      window,
      document,
      navigator,
      IntersectionObserver,
      MutationObserver,
    })
    const container = document.createElement('div')
    document.body.append(container)
    try {
      const list = (
        <SourceReadingList
          ids={['source']}
          queryKey='all'
        >
          <div>Channel</div>
        </SourceReadingList>
      )
      container.innerHTML = renderToString(list)
      expect(window.takeImpressionList).toBeDefined()
      const row = container.querySelector('[data-pw="channels-list"] > div')!
      await waitFor(() => expect(observer.mockObserve).toHaveBeenCalledWith(row))
      observer.triggerIntersection(true, row)
      observer.triggerIntersection(false, row)
      render(list, { container, hydrate: true })
      expect(queueEvent).toHaveBeenCalledExactlyOnceWith({
        type: 'impression',
        list_kind: 'sources',
        item_kind: 'rss_feed',
        item_id: 'source',
        position: 0,
      })
      expect(observer.mockObserve).toHaveBeenCalledTimes(1)
    } finally {
      document.dispatchEvent(new Event('DOMContentLoaded'))
      delete window.takeImpressionList
      window.IntersectionObserver = original
      container.remove()
    }
  })
})
