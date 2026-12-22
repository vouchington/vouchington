import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { LandingPageItem } from '@/types/landing-pages'
import { DraftItemsList } from './draft-items-list'

const noop = () => undefined
const topic = { id: 't1', name: 'Bank', slug: 'bank', topic_type: 'topic' as const }
const referralLink = {
  id: 'r1',
  label: 'My offer',
  referral_program_name: 'Bank Referrals',
  url: 'https://example.com/r',
}

describe('DraftItemsList', () => {
  it('names each item type in words', () => {
    const items = [
      { id: 'i1', type: 'link', label: 'Site', url: 'https://example.com' },
      {
        id: 'i2',
        type: 'topic_group',
        topic,
        entries: [{ id: 'e1', type: 'referral_link', referral_link: referralLink }],
      },
    ] as LandingPageItem[]

    render(
      <DraftItemsList
        draftItems={items}
        moveItem={noop}
        removeItem={noop}
        moveGroupEntry={noop}
        removeGroupEntry={noop}
      />,
    )

    for (const name of ['Link', 'Topic group', 'Referral link'])
      expect(screen.getByText(name)).toBeInTheDocument()
  })
})
