import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { vouchForLink } from '@/lib/api/client/url-vouches'
import { EmailVerificationRecoveryContext } from '@/lib/email-verification-recovery-context'
import { VouchLinkForm } from '../vouch-link-form'

const mockRefresh = vi.hoisted(() => vi.fn<() => void>())

vi.mock(import('@/lib/api/client/url-vouches'), () => ({
  vouchForLink: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  async importOriginal =>
    ({
      ...(await importOriginal()),
      useRouter: () => ({ refresh: mockRefresh }),
    }) as unknown as typeof import('next/navigation'),
)

function submit(address: string) {
  const field = screen.getByRole('textbox')
  fireEvent.change(field, { target: { value: address } })
  fireEvent.click(screen.getByRole('button'))
  return field
}

describe('VouchLinkForm', () => {
  beforeEach(() => {
    vi.mocked(vouchForLink).mockReset()
    mockRefresh.mockReset()
  })

  it.each([
    ['https://example.com/a', 'https://example.com/a'],
    ['  example.com/a  ', 'https://example.com/a'],
  ])('vouches for %j and refreshes the list', async (typed, sent) => {
    render(<VouchLinkForm />)
    const field = submit(typed)
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledOnce())
    expect(vouchForLink).toHaveBeenCalledWith(sent)
    expect(field).toHaveValue('')
  })

  it('locks the form while saving and keeps the address after a failure', async () => {
    const { promise, reject } = Promise.withResolvers<never>()
    vi.mocked(vouchForLink).mockReturnValue(promise)
    render(<VouchLinkForm />)
    const field = submit('example.com/a')
    await waitFor(() => expect(field).toBeDisabled())
    reject(new Error('offline'))
    await waitFor(() => expect(field).toBeEnabled())
    expect(field).toHaveValue('example.com/a')
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('opens email verification when the vouch needs it, and keeps the address', async () => {
    const openRecovery = vi.fn<() => void>()
    vi.mocked(vouchForLink).mockRejectedValue({ code: 'EMAIL_VERIFICATION_REQUIRED' })
    render(
      <EmailVerificationRecoveryContext value={{ openEmailVerificationRecovery: openRecovery }}>
        <VouchLinkForm />
      </EmailVerificationRecoveryContext>,
    )
    const field = submit('example.com/a')
    await waitFor(() => expect(openRecovery).toHaveBeenCalledOnce())
    await waitFor(() => expect(field).toBeEnabled())
    expect(field).toHaveValue('example.com/a')
    expect(vouchForLink).toHaveBeenCalledOnce()
  })
})
