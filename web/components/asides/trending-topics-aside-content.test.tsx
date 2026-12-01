import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TrendingTopicsAsideContent } from './trending-topics-aside-content'

describe('TrendingTopicsAsideContent', () => {
  it('shows an RSS source topic by its title, without the source URL', () => {
    render(
      <TrendingTopicsAsideContent
        heading='Trending'
        browseLabel='Browse'
        topics={[
          {
            id: 'topic-1',
            name: 'Planet Money (https://example.com/feed.xml)',
            topic_type: 'rss_feed',
            slug: 'planet-money',
          },
        ]}
      />,
    )
    expect(screen.getByRole('link', { name: 'Planet Money' })).toBeInTheDocument()
  })
})
