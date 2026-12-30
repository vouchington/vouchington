import {
  mockContinueOAuthLogin,
  mockLoginWithEmailAddress,
  mockSendEmailLoginToken,
  turnstileCallbacks,
} from '@/test-helpers/components/auth/login-form.email.mock-support'

import { createNavMock } from '@/test-helpers/next-navigation-mock'

import {
  clearRuntimePublicConfigForTest,
  setRuntimePublicConfigForTest,
} from '@/test-helpers/runtime-public-config'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { ApiError } from '@vouchington/api-client'

import { LoginForm } from '../login-form'

vi.mock(import('../mfa-step'), () => ({
  default: () => <div data-testid='mfa-step' />,
}))

const mockNav = createNavMock()

async function renderAtCodeStep() {
  const result = render(<LoginForm />)
  const emailInput = screen.getByLabelText(/email/i)
  fireEvent.change(emailInput, { target: { value: 'tests+test@voucha.ai' } })
  fireEvent.submit(emailInput.closest('form')!)
  await screen.findByLabelText(/verification code/i)
  return result
}

describe('LoginForm', () => {
  beforeEach(() => {
    setRuntimePublicConfigForTest({ facebookAppId: 'test-fb-app-id' })
    mockSendEmailLoginToken.mockReset()
    mockSendEmailLoginToken.mockResolvedValue({})
    mockLoginWithEmailAddress.mockReset()
    mockLoginWithEmailAddress.mockResolvedValue({ user: {} })
    mockContinueOAuthLogin.mockReset()
    mockContinueOAuthLogin.mockResolvedValue({})
    mockNav.refresh.mockReset()
    mockNav.replace.mockReset()
    turnstileCallbacks.reset.mockReset()
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  })

  afterEach(() => {
    clearRuntimePublicConfigForTest()
    vi.restoreAllMocks()
  })

  it('should render email input and continue button', () => {
    render(<LoginForm />)

    expect(screen.getByLabelText(/email/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /continue with email/i })).toBeInTheDocument()
  })

  it('shows Terms of Service and Privacy Policy links', () => {
    render(<LoginForm />)

    const tosLink = screen.getByRole('link', { name: /terms of service/i })
    expect(tosLink).toBeInTheDocument()
    expect(tosLink).toHaveAttribute('href', '/article/terms-of-service')

    const privacyLink = screen.getByRole('link', { name: /privacy policy/i })
    expect(privacyLink).toBeInTheDocument()
    expect(privacyLink).toHaveAttribute('href', '/article/privacy-policy')
  })

  it('should render InputOTP with 10 slots after email submission', async () => {
    render(<LoginForm />)

    const emailInput = screen.getByLabelText(/email/i)
    fireEvent.change(emailInput, { target: { value: 'tests+test@voucha.ai' } })
    fireEvent.submit(emailInput.closest('form')!)

    await waitFor(() => {
      expect(mockSendEmailLoginToken).toHaveBeenCalledWith(
        'tests+test@voucha.ai',
        undefined,
        {
          hp_website: '',
          hp_phone: '',
        },
        'en',
      )
      expect(screen.getByLabelText(/verification code/i)).toBeInTheDocument()
    })

    const otpInput = document.querySelector('[data-input-otp]')
    expect(otpInput).toBeInTheDocument()
    expect(otpInput).toHaveAttribute('maxlength', '10')
  })

  it('should disable the Log in button when fewer than 10 chars are entered', async () => {
    await renderAtCodeStep()

    const submitButton = screen.getByRole('button', { name: /log in/i })
    expect(submitButton).toBeDisabled()

    const otpInput = document.querySelector('[data-input-otp] input')!
    fireEvent.change(otpInput, { target: { value: 'ABCD' } })
    expect(submitButton).toBeDisabled()
  })

  it('submits a typed or pasted code once, as soon as it is complete', async () => {
    await renderAtCodeStep()

    const otpInput = document.querySelector('[data-input-otp] input')!
    fireEvent.change(otpInput, { target: { value: 'abcdefg23' } })
    expect(mockLoginWithEmailAddress).not.toHaveBeenCalled()
    fireEvent.change(otpInput, { target: { value: 'abcdefg234' } })

    await waitFor(() => {
      expect(mockLoginWithEmailAddress).toHaveBeenCalledExactlyOnceWith(
        'tests+test@voucha.ai',
        'ABCDEFG234',
        { hp_website: '', hp_phone: '' },
      )
    })
  })

  it('keeps the focus in the code field and the code while a code is checked and after a network error', async () => {
    const login = Promise.withResolvers<never>()
    mockLoginWithEmailAddress.mockReturnValueOnce(login.promise)
    await renderAtCodeStep()
    const submitButton = screen.getByRole('button', { name: /log in/i })

    const otpInput = document.querySelector('[data-input-otp] input')!
    fireEvent.change(otpInput, { target: { value: 'abcdefg234' } })
    await waitFor(() => expect(otpInput).toHaveAttribute('readonly'))
    // A browser drops the focus from a disabled field; jsdom does not.
    expect(otpInput).toBeEnabled()

    login.reject(new Error('Network error'))
    await waitFor(() => expect(submitButton).toBeEnabled())
    expect(otpInput).toHaveValue('ABCDEFG234')
    expect(otpInput).not.toHaveAttribute('readonly')
    expect(otpInput).toHaveFocus()
  })

  it('clears a rejected code and keeps the focus, so the next code can be pasted', async () => {
    mockLoginWithEmailAddress.mockRejectedValueOnce(new ApiError('Rejected code', 401))
    await renderAtCodeStep()

    const otpInput = document.querySelector('[data-input-otp] input')!
    fireEvent.change(otpInput, { target: { value: 'abcdefg234' } })
    await waitFor(() => expect(mockLoginWithEmailAddress).toHaveBeenCalledOnce())
    await waitFor(() => expect(otpInput).toHaveValue(''))
    expect(otpInput).toHaveFocus()
  })

  it('moves the focus to the field when a code submitted with the button is rejected', async () => {
    mockLoginWithEmailAddress.mockRejectedValueOnce(new ApiError('Rejected code', 401))
    render(
      <LoginForm
        initialEmailAddress='tests+prefill@voucha.ai'
        initialOtp='abcdefg234'
      />,
    )
    const submitButton = screen.getByRole('button', { name: /log in/i })
    submitButton.focus()
    fireEvent.click(submitButton)

    const otpInput = screen.getByLabelText(/verification code/i)
    await waitFor(() => expect(otpInput).toHaveValue(''))
    expect(otpInput).toHaveFocus()
  })

  it('does not submit a prefilled email code on focus or visibility changes', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)

    render(
      <LoginForm
        initialEmailAddress='tests+prefill@voucha.ai'
        initialOtp='abcdefg234'
      />,
    )

    expect(screen.getByLabelText(/verification code/i)).toBeInTheDocument()
    expect(mockLoginWithEmailAddress).not.toHaveBeenCalled()

    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(mockLoginWithEmailAddress).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /log in/i }))

    await waitFor(() => {
      expect(mockLoginWithEmailAddress).toHaveBeenCalledTimes(1)
      expect(mockLoginWithEmailAddress).toHaveBeenCalledWith(
        'tests+prefill@voucha.ai',
        'ABCDEFG234',
        {
          hp_website: '',
          hp_phone: '',
        },
      )
    })
  })

  it('starts on the prefilled code step and submits once after Log in is clicked', async () => {
    render(
      <LoginForm
        initialEmailAddress='tests+prefill@voucha.ai'
        initialOtp='abcdefg234'
      />,
    )

    expect(screen.getByLabelText(/verification code/i)).toBeInTheDocument()
    // The email step is hidden (not unmounted) when starting on the code step,
    // so the Facebook button is still in the DOM.
    const facebookButton = await screen.findByRole('button', {
      name: /continue with facebook/i,
      hidden: true,
    })
    expect(facebookButton).not.toBeVisible()
    expect(mockLoginWithEmailAddress).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /log in/i }))

    await waitFor(() => {
      expect(mockLoginWithEmailAddress).toHaveBeenCalledTimes(1)
      expect(mockLoginWithEmailAddress).toHaveBeenCalledWith(
        'tests+prefill@voucha.ai',
        'ABCDEFG234',
        {
          hp_website: '',
          hp_phone: '',
        },
      )
    })
  })
})
