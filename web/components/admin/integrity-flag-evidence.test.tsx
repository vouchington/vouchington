import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { IntegrityFlagEvidence } from './integrity-flag-evidence'

describe('IntegrityFlagEvidence', () => {
  it('shows mass-report aggregates without the reporter ID set', () => {
    const { container } = render(
      <IntegrityFlagEvidence
        details={{
          reporter_user_ids: ['019f7000-0000-7000-8000-000000000101'],
          reporter_count: 12,
          new_account_reporter_count: 9,
          threshold: 10,
          window_minutes: 60,
          new_account_age_days: 7,
        }}
      />,
    )
    expect(container).toHaveTextContent('New account reporters: 9')
    expect(container).toHaveTextContent('Alert threshold: 10')
    expect(container).toHaveTextContent('Window (minutes): 60')
    expect(container).toHaveTextContent('New account age (days): 7')
    expect(container).not.toHaveTextContent('019f7000-0000-7000-8000-000000000101')
    expect(container).not.toHaveTextContent('reporter_user_ids')
  })
})
