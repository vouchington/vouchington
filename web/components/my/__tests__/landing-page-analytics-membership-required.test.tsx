import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { LandingPageAnalyticsMembershipRequired } from '../landing-page-analytics-membership-required'

describe('LandingPageAnalyticsMembershipRequired', () => {
  it('names the membership that analytics needs and links to the plans', async () => {
    const { container } = render(await LandingPageAnalyticsMembershipRequired())
    expect(screen.getByText(/Plus or Pro membership/)).toBeInTheDocument()
    expect(
      container.querySelector('[data-pw="landing-page-analytics-view-plans"]'),
    ).toHaveAttribute('href', '/plans')
  })
})
