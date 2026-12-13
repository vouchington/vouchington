import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule, createNavMock } from 'vouchington-tooling/next-navigation-mock'
import { TrendingFeeds } from '../trending-feeds'

vi.mock(import('next/navigation'), () => navMockModule)
const nav = createNavMock()
const t = createTranslator('en', enMessages)

describe('TrendingFeeds', () => {
  it('renders the empty state when no feeds are available', () => {
    render(
      <TrendingFeeds
        t={t}
        data={[]}
      />,
    )
    expect(screen.getByText('No trending feeds right now.')).toBeInTheDocument()
  })

  it('links to login with the follow intent and the current page query', () => {
    nav.setPathname('/')
    const previous = window.location.href
    try {
      window.history.replaceState(null, '', '/?source=example')
      render(
        <TrendingFeeds
          t={t}
          data={[{ id: 'feed-1', title: 'Feed', displayName: 'Example', href: '/feeds/feed-1' }]}
        />,
      )
      expect(screen.getByRole('link', { name: /sign in to follow/i })).toHaveAttribute(
        'href',
        '/login?next=%2F%3Fsource%3Dexample&intent=follow',
      )
    } finally {
      nav.reset()
      window.history.replaceState(null, '', previous)
    }
  })
})
