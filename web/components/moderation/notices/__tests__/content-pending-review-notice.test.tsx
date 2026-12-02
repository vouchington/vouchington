import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ContentPendingReviewNotice } from '../content-pending-review-notice'

describe('ContentPendingReviewNotice', () => {
  it('renders the pending-review heading and explanation', () => {
    render(<ContentPendingReviewNotice />)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('Pending review')).toBeInTheDocument()
    expect(
      screen.getByText('This post is pending review. Only you can see it until it is approved.'),
    ).toBeInTheDocument()
  })
})
