import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FeedTopSection } from '../feed-top-section'
import { MediaItemListingView } from '../media-item-listing-view'

vi.mock(
  import('@/components/feed/feed-page-header'),
  () =>
    ({
      FeedPageHeader: () => <h1>My News Feed</h1>,
    }) as unknown as typeof import('@/components/feed/feed-page-header'),
)

vi.mock(import('../feed-sub-filter-dropdown'), () => ({
  FeedSubFilterDropdown: () => <div data-testid='sub-filter' />,
}))

vi.mock(
  import('@/components/seo/anonymous-structured-data-script'),
  () =>
    ({
      AnonymousStructuredDataScript: () => null,
    }) as unknown as typeof import('@/components/seo/anonymous-structured-data-script'),
)

vi.mock(import('@/components/feed/feed-view-toggle'), () => ({
  FeedViewToggle: () => <div data-testid='view-toggle' />,
}))

vi.mock(import('@/components/news/news-filters'), () => ({
  NewsFilters: () => <div data-testid='news-filters' />,
}))

vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

vi.mock(import('@/components/shared/browse-page-header'), () => ({
  BrowsePageHeader: () => <h1>News</h1>,
}))

vi.mock(import('@/components/ui/breadcrumb'), () => ({
  Breadcrumbs: () => <nav aria-label='Breadcrumb' />,
}))

function EmptyAside() {
  return <div />
}

describe('Feed and listing header clearance for AsideDrawer toggle', () => {
  it('reserves right clearance on tablet and aligns cleanly on desktop in FeedTopSection', () => {
    render(
      <FeedTopSection
        category='news'
        activeFilterPath='/feed/news'
        filters={<div />}
        viewToggle={<div />}
        action={<button type='button'>Add News Source</button>}
      />,
    )

    const actionRow = screen.getByRole('button', { name: 'Add News Source' }).parentElement
    expect(actionRow).toHaveClass('gap-3', 'sm:pr-12', 'lg:pr-0')
  })

  it('reserves right clearance on tablet and aligns cleanly on desktop in MediaItemListingView', () => {
    render(
      <MediaItemListingView
        collectionSchema={{ '@context': 'https://schema.org', '@type': 'CollectionPage' }}
        breadcrumbSchema={null}
        itemListSchema={{ '@context': 'https://schema.org', '@type': 'ItemList' }}
        breadcrumbItems={[]}
        routeKey='news'
        headerActions={<button type='button'>Add News Source</button>}
        feed={<div />}
        aside={EmptyAside}
      />,
    )

    const headerRow = screen.getByRole('button', { name: 'Add News Source' }).parentElement
    expect(headerRow).toHaveClass('sm:pr-12', 'lg:pr-0')
  })
})
