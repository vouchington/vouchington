import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ReportClusterActions } from '../report-cluster-actions'

function renderActions() {
  const onReview = vi.fn<() => void>()
  const onDismiss = vi.fn<() => void>()
  render(
    <ReportClusterActions
      disabled={false}
      loadingAction={null}
      canRemoveTarget={false}
      hasPendingReports
      isPartialReportSet={false}
      onDismiss={onDismiss}
      onRemoveTarget={vi.fn<() => void>()}
      onReview={onReview}
    />,
  )
  return { onReview, onDismiss }
}

describe('ReportClusterActions', () => {
  it('asks before reviewing every report', () => {
    const { onReview, onDismiss } = renderActions()

    // While the dialog is open the page behind it is hidden, so the only match is the confirm.
    fireEvent.click(screen.getByRole('button', { name: 'Review all' }))
    expect(onReview).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onReview).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Review all' }))
    fireEvent.click(screen.getByRole('button', { name: 'Review all' }))
    expect(onReview).toHaveBeenCalledTimes(1)
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('asks before dismissing every report', () => {
    const { onReview, onDismiss } = renderActions()

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss all' }))
    expect(onDismiss).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss all' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(onReview).not.toHaveBeenCalled()
  })
})
