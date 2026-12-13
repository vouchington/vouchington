import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages, esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { configure, render, screen } from '@testing-library/react'
import { TopCommunities } from '../top-communities'
import {
  makeCommunitiesSearchResponse,
  makeCommunity,
  makeCommunityMetrics,
} from '@/test-helpers/api-responses'
import { projectTopCommunities } from '@/lib/view-models/homepage-view-models'

configure({ testIdAttribute: 'data-pw' })

vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({
        children,
        href,
        prefetch: _prefetch,
        ...props
      }: {
        children: ReactNode
        href: string
        prefetch?: boolean
        [k: string]: unknown
      }) => (
        <a
          href={href}
          {...props}
        >
          {children}
        </a>
      ),
    }) as unknown as typeof import('next/link'),
)

vi.mock(import('@/lib/links/entity-href'), () => ({
  communityHref: (community: { slug: string }) => `/communities/${community.slug}`,
}))

const t = createTranslator('en', enMessages)

describe('TopCommunities', () => {
  it('renders error fallback when data is null', () => {
    render(
      <TopCommunities
        t={t}
        data={null}
      />,
    )

    expect(screen.getByText('Unable to load communities.')).toBeInTheDocument()
    expect(screen.queryByTestId('top-communities')).toBeNull()
    expect(screen.queryByTestId('top-communities-empty')).toBeNull()
  })

  it('renders empty fallback when results are empty', () => {
    const data = makeCommunitiesSearchResponse({ communities: [] })

    render(
      <TopCommunities
        t={t}
        data={projectTopCommunities(data)}
      />,
    )

    expect(screen.getByTestId('top-communities-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('top-communities')).toBeNull()
  })

  it('renders community links with names', () => {
    const community = makeCommunity({ name: 'Credit Card Fans', slug: 'credit-card-fans' })
    const data = makeCommunitiesSearchResponse({ communities: [community] })

    render(
      <TopCommunities
        t={t}
        data={projectTopCommunities(data)}
      />,
    )

    expect(screen.getByTestId('top-communities')).toBeInTheDocument()
    expect(screen.queryByTestId('top-communities-empty')).toBeNull()
    const link = screen.getByRole('link', { name: /Credit Card Fans/ })
    expect(link.getAttribute('href')).toBe('/communities/credit-card-fans')
    expect(screen.getByRole('link', { name: 'Browse all communities →' })).toBeInTheDocument()
  })

  it('pluralizes the member count', () => {
    const solo = makeCommunity({ id: 'community-solo', name: 'Solo Club', slug: 'solo-club' })
    const crowd = makeCommunity({ id: 'community-crowd', name: 'Crowd Club', slug: 'crowd-club' })
    const data = makeCommunitiesSearchResponse({
      communities: [solo, crowd],
      communityMetrics: {
        [solo.id]: makeCommunityMetrics({ id: solo.id, member_count: 1 }),
        [crowd.id]: makeCommunityMetrics({ id: crowd.id, member_count: 1200 }),
      },
    })

    render(
      <TopCommunities
        t={t}
        data={projectTopCommunities(data)}
      />,
    )

    expect(screen.getByRole('link', { name: /Solo Club/ }).textContent).toBe('Solo Club1 member')
    expect(screen.getByRole('link', { name: /Crowd Club/ }).textContent).toBe(
      'Crowd Club1,200 members',
    )
  })

  it('renders member counts in the resolved UI locale', () => {
    const community = makeCommunity({ name: 'Cafe Fans', slug: 'cafe-fans' })
    const data = makeCommunitiesSearchResponse({
      communities: [community],
      communityMetrics: {
        [community.id]: makeCommunityMetrics({ id: community.id, member_count: 1 }),
      },
    })

    render(
      <TopCommunities
        data={projectTopCommunities(data)}
        t={createTranslator('es', esMessages)}
      />,
    )

    expect(screen.getByRole('link', { name: /Cafe Fans/ }).textContent).toBe('Cafe Fans1 miembro')
  })
})
