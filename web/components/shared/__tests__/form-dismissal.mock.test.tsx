import '@/test-helpers/next-navigation.mock-support'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AppealDialog } from '@/components/appeals/appeal-dialog'
import { DisputeReviewDialog } from '@/components/disputes/dispute-review-dialog'
import { SubmitSourceButton } from '@/components/sources/submit-source-dialog'
import { ReportDialog } from '../report-dialog'

vi.mock(import('@/components/shared/turnstile-field'), () => ({ TurnstileField: () => null }))

function checkEscape() {
  const field = screen.getByRole('textbox')
  fireEvent.change(field, { target: { value: 'unfinished' } })
  fireEvent.keyDown(field, { key: 'Escape' })
  expect(screen.getByRole('alertdialog', { name: 'Discard your changes?' })).toBeVisible()
  return field
}

describe('Unsaved text', () => {
  it('guards an appeal statement', () => {
    render(<AppealDialog warningId='warning' />)
    fireEvent.click(screen.getByRole('button', { name: 'File an appeal' }))
    expect(checkEscape()).toHaveValue('unfinished')
  })

  it('guards a dispute claim', () => {
    render(
      <DisputeReviewDialog
        open
        onOpenChange={vi.fn<() => void>()}
        postId='post'
        topicId='topic'
      />,
    )
    expect(checkEscape()).toHaveValue('unfinished')
  })

  it('guards source URLs', () => {
    render(<SubmitSourceButton />)
    fireEvent.click(screen.getByRole('button', { name: /submit source/i }))
    expect(checkEscape()).toHaveValue('unfinished')
  })

  it('guards a report note but allows explicit cancellation', () => {
    const change = vi.fn<(open: boolean) => void>()
    render(
      <ReportDialog
        open
        entityType='post'
        entityId='post'
        onOpenChange={change}
      />,
    )
    expect(checkEscape()).toHaveValue('unfinished')
    expect(change).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(change).toHaveBeenCalledExactlyOnceWith(false)
  })
})
