import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ReferralLinkFeedItem, ReferralLinkFeedUser } from '@/types/api-responses'
import { ReferralLinkFeedCard } from '../referral-link-feed-card'

const item: ReferralLinkFeedItem = {
  id: 'item-1',
  user_id: 'user-1',
  referral_program_id: 'program-1',
  referral_program_name: 'Chase Sapphire',
  referral_program_slug: 'chase-sapphire',
  url: 'https://example.com/refer/jordan',
  label: 'Bonus for both of us',
}

const user: ReferralLinkFeedUser = {
  id: 'user-1',
  username: 'jordan',
  display_name: 'Jordan Lee',
  profile_image_id: null,
}

describe('ReferralLinkFeedCard', () => {
  it.each([
    { name: 'the username', sharer: user, label: '@jordan' },
    { name: 'the display name', sharer: { ...user, username: null }, label: 'Jordan Lee' },
    {
      name: 'an unnamed member',
      sharer: { ...user, username: null, display_name: null },
      label: 'Unnamed user',
    },
  ])('names the sharer by $name', ({ sharer, label }) => {
    render(
      <ReferralLinkFeedCard
        item={item}
        user={sharer}
      />,
    )

    expect(screen.getByText(label)).toBeInTheDocument()
  })

  it('shows the program, label and link without a sharer', () => {
    render(
      <ReferralLinkFeedCard
        item={item}
        user={undefined}
      />,
    )

    expect(screen.getByRole('link', { name: 'Chase Sapphire' })).toHaveAttribute(
      'href',
      '/referral-program/chase-sapphire',
    )
    expect(screen.getByText('Bonus for both of us')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', item.url)
  })
})
