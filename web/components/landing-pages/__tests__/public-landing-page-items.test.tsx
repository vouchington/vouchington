import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { getTranslations } from '@/lib/i18n/get-translations'
import { landingPageCandidates } from '@/storybook/entities/fixtures/landing'
import { PublicLandingPageItems } from '../public-landing-page-items'

describe('PublicLandingPageItems featured review', () => {
  it('shows a plain-text excerpt with no link inside the card link', async () => {
    const review = {
      ...landingPageCandidates.reviews[0]!,
      title: 'Card review',
      markdown: 'A **great** card, see [the terms](https://example.com/terms).',
    }
    render(
      <PublicLandingPageItems
        items={[{ id: 'item-1', type: 'review', review }]}
        t={await getTranslations()}
      />,
    )

    expect(screen.getByText('A great card, see the terms.')).toBeInTheDocument()
    expect(screen.getAllByRole('link')).toHaveLength(1)
  })
})
