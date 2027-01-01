import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { makeRssFeedItem } from '@/test-helpers/api-responses'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { NewsItemCard } from '../news-item-card'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
createNavMock().setPathname('/feed/news')

vi.mock(
  import('@/lib/auth/context'),
  () =>
    ({
      useAuth: () => ({ isAuthenticated: true }),
      useOptionalAuth: () => null,
    }) as unknown as typeof import('@/lib/auth/context'),
)

vi.mock(import('@/components/shared/follower-share-actions'), () => ({
  FollowerShareActions: ({ menuLeadingItems }: { menuLeadingItems?: ReactNode }) => (
    <div>{menuLeadingItems}</div>
  ),
}))

vi.mock(import('@/components/lists/add-to-list-menu-item'), () => ({
  AddToListMenuItem: ({ itemType, entityId }: { itemType: string; entityId: string }) => (
    <button type='button'>
      Add {itemType} {entityId} to list
    </button>
  ),
}))

vi.mock(import('@/components/shared/report-menu-item'), () => ({
  ReportMenuItem: () => <span hidden />,
  ReportMenuKebab: () => <span hidden />,
}))

vi.mock(import('@/components/feed/manage-categories-menu-item'), () => ({
  ManageCategoriesMenuItem: () => <span hidden />,
}))

describe('NewsItemCard menu', () => {
  it('offers to add the article to a list', async () => {
    const item = makeRssFeedItem()
    render(
      <NewsItemCard
        item={item}
        footer={null}
      />,
    )
    expect(
      await screen.findByRole('button', { name: `Add rss_feed_item ${item.id} to list` }),
    ).toBeInTheDocument()
  })
})
