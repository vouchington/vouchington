import { useFreshAuthenticationMock } from '@/test-helpers/components/my/mfa-reauth-dialog.mock-support'
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock(import('@/components/my/use-fresh-authentication'), () => ({
  useFreshAuthentication: useFreshAuthenticationMock,
}))
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock(import('@/lib/api/client'), () => ({
  deleteMyEmailAddress: vi.fn<VitestLooseMock>(),
  requestMyEmailAddressVerification: vi.fn<VitestLooseMock>(),
  setPrimaryMyEmailAddress: vi.fn<VitestLooseMock>(),
  verifyMyEmailAddress: vi.fn<VitestLooseMock>(),
}))

const { toastMock } = vi.hoisted(() => {
  const mock = Object.assign(vi.fn<VitestLooseMock>(), {
    error: vi.fn<VitestLooseMock>(),
    success: vi.fn<VitestLooseMock>(),
    info: vi.fn<VitestLooseMock>(),
  })
  return { toastMock: mock }
})

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: toastMock,
    }) as unknown as typeof import('sonner'),
)

vi.mock(import('@/lib/on-error'), () => ({
  default: (
    err: unknown,
    options: { fallback: string; displayMessageByCode?: Record<string, string> },
  ) => {
    const code =
      err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
        ? err.code
        : undefined
    const message = (code && options.displayMessageByCode?.[code]) || options.fallback
    toastMock.error(message)
    return message
  },
  onSuccess: (message: string) => {
    toastMock.success(message)
  },
}))

import { ApiError } from '@vouchington/api-client'
import { EmailManager } from '../email-manager'
import {
  deleteMyEmailAddress,
  requestMyEmailAddressVerification,
  setPrimaryMyEmailAddress,
  verifyMyEmailAddress,
} from '@/lib/api/client'
import type { EmailAddress } from '@/types/user'

const mockDelete = vi.mocked(deleteMyEmailAddress)
const mockRequest = vi.mocked(requestMyEmailAddressVerification)
const mockSetPrimary = vi.mocked(setPrimaryMyEmailAddress)
const mockVerify = vi.mocked(verifyMyEmailAddress)

function makeEmail(addr: string, isPrimary = false): EmailAddress {
  return {
    email_address: addr,
    is_primary: isPrimary,
    verified_at: '2024-01-01T00:00:00Z',
    created_at: '2024-01-01T00:00:00Z',
  } as EmailAddress
}

function makeEmailPage(results: EmailAddress[]) {
  return {
    results,
    page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
  }
}

describe('EmailManager error handling', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows translated recovery guidance when adding an email exceeds the cap', async () => {
    mockRequest.mockRejectedValueOnce(
      Object.assign(new Error('capacity'), { code: 'EMAIL_ADDRESS_LIMIT_REACHED' }),
    )
    render(<EmailManager initialData={makeEmailPage([])} />)
    fireEvent.change(screen.getByLabelText('New email address'), {
      target: { value: 'owned@example.test' },
    })
    fireEvent.click(screen.getByRole('button', { name: /send verification code/i }))
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        'You have reached the email address limit. Remove one before adding another.',
      ),
    )
  })

  it('reports request-verification failures via onError fallback', async () => {
    mockRequest.mockRejectedValueOnce(new Error('Send failed'))

    render(<EmailManager initialData={makeEmailPage([])} />)
    const input = screen.getByLabelText('New email address') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'tests+new@voucha.ai' } })
    const sendButtons = screen.getAllByRole('button')
    const sendBtn = sendButtons.find(btn => btn.getAttribute('type') === 'submit')
    fireEvent.click(sendBtn!)

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Failed to send verification code')
    })
  })

  it('reports verify failures via onError fallback', async () => {
    mockRequest.mockResolvedValueOnce({ email_address: 'tests+normalized@voucha.ai' })
    mockVerify.mockRejectedValueOnce(new Error('Invalid code'))

    render(<EmailManager initialData={makeEmailPage([])} />)
    const input = screen.getByLabelText('New email address') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'tests+new@voucha.ai' } })
    const sendButtons = screen.getAllByRole('button')
    const sendBtn = sendButtons.find(btn => btn.getAttribute('type') === 'submit')
    fireEvent.click(sendBtn!)

    // Wait for the verification step to render, then type a full OTP value to trigger
    // autosubmit (the OTP onChange invokes submitVerify when length === 10).
    const otpInput = (await screen.findByLabelText(/verification code/i)) as HTMLInputElement
    fireEvent.input(otpInput, { target: { value: 'ABCDEFG234' } })

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Invalid or expired verification code')
    })
  })

  it.each([
    { name: 'clears a rejected code', error: new ApiError('Invalid code', 400), value: '' },
    {
      name: 'keeps a valid code when the address limit is reached',
      error: new ApiError('Limit', 400, { code: 'EMAIL_ADDRESS_LIMIT_REACHED' }),
      value: 'ABCDEFG234',
    },
    {
      name: 'keeps the code after a server error',
      error: new ApiError('Unavailable', 503),
      value: 'ABCDEFG234',
    },
  ])('$name', async ({ error, value }) => {
    mockRequest.mockResolvedValueOnce({ email_address: 'tests+normalized@voucha.ai' })
    mockVerify.mockRejectedValueOnce(error)

    render(<EmailManager initialData={makeEmailPage([])} />)
    fireEvent.change(screen.getByLabelText('New email address'), {
      target: { value: 'tests+new@voucha.ai' },
    })
    fireEvent.click(screen.getByRole('button', { name: /send verification code/i }))
    const otpInput = await screen.findByLabelText(/verification code/i)
    fireEvent.input(otpInput, { target: { value: 'ABCDEFG234' } })

    await waitFor(() => expect(toastMock.error).toHaveBeenCalledOnce())
    await waitFor(() => expect(otpInput).not.toHaveAttribute('readonly'))
    expect(otpInput).toHaveValue(value)
  })

  it('moves the focus to the field when a code submitted with the button is rejected', async () => {
    mockRequest.mockResolvedValueOnce({ email_address: 'tests+normalized@voucha.ai' })
    mockVerify.mockRejectedValueOnce(new ApiError('Unavailable', 503))
    mockVerify.mockRejectedValueOnce(new ApiError('Invalid code', 400))

    render(<EmailManager initialData={makeEmailPage([])} />)
    fireEvent.change(screen.getByLabelText('New email address'), {
      target: { value: 'tests+new@voucha.ai' },
    })
    fireEvent.click(screen.getByRole('button', { name: /send verification code/i }))
    const otpInput = await screen.findByLabelText(/verification code/i)
    fireEvent.input(otpInput, { target: { value: 'ABCDEFG234' } })
    const verifyButton = await screen.findByRole('button', { name: 'Verify' })
    await waitFor(() => expect(verifyButton).toBeEnabled())
    verifyButton.focus()
    fireEvent.click(verifyButton)

    await waitFor(() => expect(otpInput).toHaveValue(''))
    expect(otpInput).toHaveFocus()
  })

  it('reports set-primary failures via onError fallback', async () => {
    mockSetPrimary.mockRejectedValueOnce(new Error('Set primary failed'))

    render(
      <EmailManager
        initialData={makeEmailPage([
          makeEmail('tests+a@voucha.ai', true),
          makeEmail('tests+b@voucha.ai'),
        ])}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /set primary/i }))

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Failed to update primary email')
    })
  })

  it('reports remove failures via onError fallback', async () => {
    mockDelete.mockRejectedValueOnce(new Error('Delete failed'))

    render(<EmailManager initialData={makeEmailPage([makeEmail('tests+a@voucha.ai')])} />)
    fireEvent.click(screen.getByRole('button', { name: /remove/i }))

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Failed to remove email address')
    })
  })

  it('emits onSuccess on successful verify', async () => {
    mockRequest.mockResolvedValueOnce({ email_address: 'tests+normalized@voucha.ai' })
    mockVerify.mockResolvedValueOnce(
      makeEmailPage([makeEmail('tests+new@voucha.ai', true)]) as never,
    )

    render(<EmailManager initialData={makeEmailPage([])} />)
    const input = screen.getByLabelText('New email address') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'tests+new@voucha.ai' } })
    const sendButtons = screen.getAllByRole('button')
    const sendBtn = sendButtons.find(btn => btn.getAttribute('type') === 'submit')
    fireEvent.click(sendBtn!)

    const otpInput = (await screen.findByLabelText(/verification code/i)) as HTMLInputElement
    fireEvent.input(otpInput, { target: { value: 'ABCDEFG234' } })

    await waitFor(() => {
      expect(toastMock.success).toHaveBeenCalledWith('Email verified')
    })
  })

  it('emits onSuccess on successful set-primary', async () => {
    mockSetPrimary.mockResolvedValueOnce(
      makeEmailPage([
        makeEmail('tests+a@voucha.ai'),
        makeEmail('tests+b@voucha.ai', true),
      ]) as never,
    )

    render(
      <EmailManager
        initialData={makeEmailPage([
          makeEmail('tests+a@voucha.ai', true),
          makeEmail('tests+b@voucha.ai'),
        ])}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /set primary/i }))

    await waitFor(() => {
      expect(toastMock.success).toHaveBeenCalledWith('Primary email updated')
    })
  })

  it('emits onSuccess on successful remove', async () => {
    mockDelete.mockResolvedValueOnce(undefined as never)

    render(<EmailManager initialData={makeEmailPage([makeEmail('tests+a@voucha.ai')])} />)
    fireEvent.click(screen.getByRole('button', { name: /remove/i }))

    await waitFor(() => {
      expect(toastMock.success).toHaveBeenCalledWith('Email removed')
    })
  })
})
