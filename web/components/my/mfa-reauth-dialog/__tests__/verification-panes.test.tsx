import { render, screen, fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  EmailVerificationPane,
  TotpVerificationPane,
} from '@/components/my/mfa-reauth-dialog/verification-panes'
import { MethodSelector } from '@/components/my/mfa-reauth-dialog/method-selector'
import type { ReauthMethod } from '@/components/my/mfa-reauth-dialog/methods'

describe('MFA re-authentication verification panes', () => {
  it('rejects an unsupported method from a malformed method list', () => {
    expect(() =>
      render(
        <MethodSelector
          loading={false}
          method={undefined}
          methods={['unsupported' as ReauthMethod]}
          setEmailCode={() => {}}
          setEmailSent={() => {}}
          setMethod={() => {}}
          setSentToEmail={() => {}}
        />,
      ),
    ).toThrow('Unsupported reauthentication method: unsupported')
  })

  it('labels the authenticator code input with the visible instruction', () => {
    render(
      <TotpVerificationPane
        loading={false}
        totpCode=''
        handleTotpVerify={vi.fn<(code: string) => void>()}
        setTotpCode={vi.fn<(code: string) => void>()}
      />,
    )

    expect(
      screen.getByRole('textbox', {
        name: 'Enter the 6-digit code from your authenticator app',
      }),
    ).toBeInTheDocument()
  })

  it('locks the authenticator code without disabling it, and ignores a code while one is checked', () => {
    const verify = vi.fn<(code: string) => void>()
    const pane = (loading: boolean) => (
      <TotpVerificationPane
        loading={loading}
        totpCode=''
        handleTotpVerify={verify}
        setTotpCode={vi.fn<(code: string) => void>()}
      />
    )
    const { rerender } = render(pane(true))
    const input = screen.getByRole('textbox')
    // A disabled field would lose the focus, so a rejected code could not be retyped at once.
    expect(input).toBeEnabled()
    expect(input).toHaveAttribute('readonly')
    fireEvent.change(input, { target: { value: '123456' } })
    expect(verify).not.toHaveBeenCalled()

    rerender(pane(false))
    fireEvent.change(input, { target: { value: '654321' } })
    expect(verify).toHaveBeenCalledExactlyOnceWith('654321')
  })

  it('accepts a full base32 email code and verifies it with the button', () => {
    const verify = vi.fn<(code: string) => void>()
    render(
      <EmailVerificationPane
        emailCode='ABCDEFG234'
        emailSent
        loading={false}
        resendSecondsLeft={0}
        sentToEmail='tests+mfa-reauth@voucha.ai'
        handleEmailVerify={verify}
        handleSendEmail={vi.fn<() => void>()}
        setEmailCode={vi.fn<(code: string) => void>()}
      />,
    )

    expect(
      screen.getByRole('textbox', {
        name: 'Verification code',
      }),
    ).toHaveAttribute('maxlength', '10')
    expect(verify).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    expect(verify).toHaveBeenCalledWith('ABCDEFG234')
  })

  it('verifies a typed or pasted email code as soon as it is complete', () => {
    const verify = vi.fn<(code: string) => void>()
    const setEmailCode = vi.fn<(code: string) => void>()
    render(
      <EmailVerificationPane
        emailCode=''
        emailSent
        loading={false}
        resendSecondsLeft={0}
        sentToEmail='tests+mfa-reauth@voucha.ai'
        handleEmailVerify={verify}
        handleSendEmail={vi.fn<() => void>()}
        setEmailCode={setEmailCode}
      />,
    )
    const input = screen.getByRole('textbox', { name: 'Verification code' })

    fireEvent.change(input, { target: { value: 'abcdefg23' } })
    expect(setEmailCode).toHaveBeenLastCalledWith('ABCDEFG23')
    expect(verify).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: 'abcdefg234' } })
    expect(setEmailCode).toHaveBeenLastCalledWith('ABCDEFG234')
    expect(verify).toHaveBeenCalledExactlyOnceWith('ABCDEFG234')
  })

  it('focuses the email code field and submits a complete code through its own form', () => {
    const verify = vi.fn<(code: string) => void>()
    const outerSubmit = vi.fn<() => void>()
    const pane = (loading: boolean) => (
      <div onSubmit={outerSubmit}>
        <EmailVerificationPane
          emailCode='ABCDEFG234'
          emailSent
          loading={loading}
          resendSecondsLeft={0}
          sentToEmail='tests+mfa-reauth@voucha.ai'
          handleEmailVerify={verify}
          handleSendEmail={vi.fn<() => void>()}
          setEmailCode={vi.fn<(code: string) => void>()}
        />
      </div>
    )
    const { rerender } = render(pane(false))
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Verification code' })
    expect(input).toHaveFocus()

    input.form!.requestSubmit()
    expect(verify).toHaveBeenCalledExactlyOnceWith('ABCDEFG234')
    expect(outerSubmit).not.toHaveBeenCalled()

    rerender(pane(true))
    expect(input).toHaveFocus()
    expect(input).toHaveAttribute('readonly')
    fireEvent.submit(input.form!)
    expect(verify).toHaveBeenCalledOnce()
  })

  it('uses unique label ids when repeated verification panes render', () => {
    render(
      <>
        <TotpVerificationPane
          loading={false}
          totpCode=''
          handleTotpVerify={vi.fn<(code: string) => void>()}
          setTotpCode={vi.fn<(code: string) => void>()}
        />
        <TotpVerificationPane
          loading={false}
          totpCode=''
          handleTotpVerify={vi.fn<(code: string) => void>()}
          setTotpCode={vi.fn<(code: string) => void>()}
        />
        <EmailVerificationPane
          emailCode=''
          emailSent
          loading={false}
          resendSecondsLeft={0}
          sentToEmail='tests+mfa-reauth@voucha.ai'
          handleEmailVerify={vi.fn<(code: string) => void>()}
          handleSendEmail={vi.fn<() => void>()}
          setEmailCode={vi.fn<(code: string) => void>()}
        />
        <EmailVerificationPane
          emailCode=''
          emailSent
          loading={false}
          resendSecondsLeft={0}
          sentToEmail='tests+mfa-reauth@voucha.ai'
          handleEmailVerify={vi.fn<(code: string) => void>()}
          handleSendEmail={vi.fn<() => void>()}
          setEmailCode={vi.fn<(code: string) => void>()}
        />
      </>,
    )

    const labelIds = [
      ...screen.getAllByRole('textbox', {
        name: 'Enter the 6-digit code from your authenticator app',
      }),
      ...screen.getAllByRole('textbox', {
        name: 'Verification code',
      }),
    ].map(input => input.getAttribute('aria-labelledby'))

    expect(labelIds.every(Boolean)).toBe(true)
    expect(new Set(labelIds).size).toBe(labelIds.length)
  })

  it('shows the code input with a recently-sent note when the address is not known', () => {
    render(
      <EmailVerificationPane
        emailCode=''
        emailSent
        loading={false}
        resendSecondsLeft={30}
        sentToEmail=''
        handleEmailVerify={vi.fn<(code: string) => void>()}
        handleSendEmail={vi.fn<() => void>()}
        setEmailCode={vi.fn<(code: string) => void>()}
      />,
    )

    expect(
      screen.getByText('A code was already sent to your email. Enter it below.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Verification code' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Resend in 30s' })).toBeDisabled()
  })
})
