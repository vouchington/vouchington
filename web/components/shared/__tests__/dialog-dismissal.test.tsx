import '@/test-helpers/next-navigation.mock-support'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { IssueWarningDialog } from '../issue-warning-dialog'

describe('Unsaved text', () => {
  it('keeps the draft under one question and restores focus after each answer', async () => {
    render(<IssueWarningDialog userId='user-1' />)
    const trigger = screen.getByRole('button', { name: /issue warning/i })
    trigger.focus()
    fireEvent.click(trigger)
    const field = screen.getByPlaceholderText(/internal reason/i)
    field.focus()
    fireEvent.change(field, { target: { value: 'draft' } })
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(
      'You’ll lose your unsaved changes.',
    )
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    await waitFor(() => expect(field).toHaveFocus())
    expect(field).toHaveValue('draft')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    await waitFor(() => expect(trigger).toHaveFocus())
  })
})
