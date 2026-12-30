import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { VerifyEmailForm } from './verify-email-form'

function form(state: { disabled?: boolean; loading: boolean }) {
  return (
    <VerifyEmailForm
      {...state}
      pendingEmail='tests+verify@voucha.ai'
      submitting={{ current: false }}
      token='ABCDEFG234'
      onCancel={vi.fn<() => void>()}
      onSubmit={vi.fn<() => void>()}
      setToken={vi.fn<(token: string) => void>()}
      submitVerify={vi.fn<(token: string) => void>()}
    />
  )
}

describe('VerifyEmailForm', () => {
  it('keeps the focus in the code field while a code is checked and after it is rejected', () => {
    const { rerender } = render(form({ loading: false }))
    const input = screen.getByLabelText('Verification code')
    input.focus()

    rerender(form({ loading: true }))
    // A browser drops the focus from a disabled field; jsdom does not.
    expect(input).toBeEnabled()
    expect(input).toHaveAttribute('readonly')

    rerender(form({ loading: false }))
    expect(input).not.toHaveAttribute('readonly')
    expect(input).toHaveFocus()
  })

  it('disables the code field while another request runs', () => {
    render(form({ disabled: true, loading: false }))
    expect(screen.getByLabelText('Verification code')).toBeDisabled()
  })
})
