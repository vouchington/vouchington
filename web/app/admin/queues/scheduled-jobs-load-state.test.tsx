import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ScheduledJobsErrorAlert } from './scheduled-jobs-load-state'

describe('scheduled jobs error alert', () => {
  it('renders the reusable error alert with an optional title', () => {
    render(
      <ScheduledJobsErrorAlert
        error='API unavailable'
        title='Error Loading Scheduled Jobs'
      />,
    )

    expect(
      screen.getByRole('heading', { level: 2, name: 'Error Loading Scheduled Jobs' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveAttribute('aria-live', 'polite')
    expect(screen.getByText('API unavailable')).toBeInTheDocument()
  })
})
