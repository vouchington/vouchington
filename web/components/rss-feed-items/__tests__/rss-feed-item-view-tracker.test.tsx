import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import * as analytics from '@/lib/api/client/rss-feed-analytics'
import { RssFeedItemViewTracker } from '../rss-feed-item-view-tracker'

describe('RssFeedItemViewTracker', () => {
  it('renders no markup and queues one view per mount', () => {
    using trackRssFeedItemView = vi
      .spyOn(analytics, 'trackRssFeedItemView')
      .mockReturnValue(undefined)
    const { container, rerender } = render(<RssFeedItemViewTracker itemId='item-123' />)
    expect(container.firstChild).toBeNull()
    expect(trackRssFeedItemView).toHaveBeenCalledExactlyOnceWith('item-123')

    rerender(<RssFeedItemViewTracker itemId='item-123' />)
    rerender(<RssFeedItemViewTracker itemId='item-456' />)
    expect(container.firstChild).toBeNull()
    expect(trackRssFeedItemView).toHaveBeenCalledExactlyOnceWith('item-123')
  })
})
