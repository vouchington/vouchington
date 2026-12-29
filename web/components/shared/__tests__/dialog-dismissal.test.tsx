import '@/test-helpers/next-navigation.mock-support'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { askedBeforeLeaving, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { IssueWarningDialog } from '../issue-warning-dialog'

describe('Unsaved text', () => {
  it('returns to the current field when navigation follows a cancelled dismissal', async () => {
    renderWithSiteLink(<IssueWarningDialog userId='user-1' />)
    fireEvent.click(screen.getByRole('button', { name: /issue warning/i }))
    const reason = screen.getByPlaceholderText(/internal reason/i)
    reason.focus()
    fireEvent.change(reason, { target: { value: 'internal' } })
    fireEvent.keyDown(reason, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    await waitFor(() => expect(reason).toHaveFocus())
    const message = screen.getByRole('textbox', { name: /public message/i })
    message.focus()
    fireEvent.change(message, { target: { value: 'public' } })
    expect(askedBeforeLeaving()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    await waitFor(() => expect(message).toHaveFocus())
  })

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
