import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import * as analytics from '@/lib/api/client/rss-feed-analytics'
import { RssFeedViewTracker } from '../rss-feed-view-tracker'

describe('RssFeedViewTracker', () => {
  it('renders no markup and queues one view per mount', () => {
    using trackRssFeedView = vi.spyOn(analytics, 'trackRssFeedView').mockReturnValue(undefined)
    const { container, rerender } = render(<RssFeedViewTracker rssFeedId='feed-123' />)
    expect(container.firstChild).toBeNull()
    expect(trackRssFeedView).toHaveBeenCalledExactlyOnceWith('feed-123')

    rerender(<RssFeedViewTracker rssFeedId='feed-123' />)
    rerender(<RssFeedViewTracker rssFeedId='feed-456' />)
    expect(container.firstChild).toBeNull()
    expect(trackRssFeedView).toHaveBeenCalledExactlyOnceWith('feed-123')
  })
})
