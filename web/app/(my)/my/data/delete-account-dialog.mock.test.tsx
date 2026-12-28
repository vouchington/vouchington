import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi, afterEach } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { MfaReauthDialogMock } from '@/test-helpers/components/my/mfa-reauth-dialog.mock-support'
import { DeleteAccountDialog } from './delete-account-dialog'

const { mockDeleteUser, mockGetMfaStatus, mockOnError, mockRefresh } = vi.hoisted(() => ({
  mockDeleteUser: vi.fn<VitestLooseMock>(),
  mockGetMfaStatus: vi.fn<VitestLooseMock>().mockResolvedValue({ totp_count: 0 }),
  mockOnError: vi.fn<VitestLooseMock>(),
  mockRefresh: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ refresh: mockRefresh }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/auth/logout'), () => ({
  logout: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/users'), () => ({
  deleteUser: mockDeleteUser,
}))

vi.mock(import('@/lib/on-error'), () => ({
  default: mockOnError,
}))

vi.mock(
  import('@/components/my/mfa-reauth-dialog'),
  () =>
    ({
      MfaReauthDialog: MfaReauthDialogMock,
    }) as unknown as typeof import('@/components/my/mfa-reauth-dialog'),
)
vi.mock(
  import('@/lib/api/client'),
  () =>
    ({
      getMfaStatusClient: mockGetMfaStatus,
    }) as unknown as typeof import('@/lib/api/client'),
)

function submitDeletion() {
  render(<DeleteAccountDialog userId='user-1' />)
  fireEvent.click(screen.getByRole('button', { name: 'Delete Account' }))
  fireEvent.change(screen.getByLabelText(/Type/), { target: { value: 'delete my account' } })
  fireEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
}

async function answerConfirmation(button: 'Verify MFA' | 'Close MFA') {
  await waitFor(() =>
    expect(screen.getByTestId('mfa-reauth-dialog')).toHaveAttribute('data-open', 'true'),
  )
  expect(mockDeleteUser).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: button }))
}

describe('DeleteAccountDialog', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('shows backend error details when account deletion fails', async () => {
    mockOnError.mockReturnValue('You must transfer organization ownership first')
    mockDeleteUser.mockRejectedValueOnce(
      new ApiError('API request failed: Conflict', 409, {
        error: 'You must transfer organization ownership first',
      }),
    )

    submitDeletion()
    await answerConfirmation('Verify MFA')

    await waitFor(() => {
      expect(screen.getByText('You must transfer organization ownership first')).toBeInTheDocument()
      expect(screen.queryByRole('alert')).toBeNull()
    })
    expect(mockOnError).toHaveBeenCalledWith(expect.any(ApiError), {
      fallback: 'An unexpected error occurred',
      tags: { form: 'delete-account' },
    })
  })

  it('shows plain text backend errors when account deletion fails', async () => {
    mockOnError.mockReturnValue('No')
    mockDeleteUser.mockRejectedValueOnce(new ApiError('API request failed: Bad Request', 400, 'No'))

    submitDeletion()
    await answerConfirmation('Verify MFA')

    await waitFor(() => {
      expect(screen.getByText('No')).toBeInTheDocument()
      expect(screen.queryByRole('alert')).toBeNull()
    })
  })

  it('deletes with the proof once the member confirms', async () => {
    mockDeleteUser.mockResolvedValueOnce({ logout: true })

    submitDeletion()
    await answerConfirmation('Verify MFA')

    await waitFor(() => expect(mockDeleteUser).toHaveBeenCalledWith('user-1', 'reauth-token'))
  })

  it('stays open while the confirmation is loading, so a cancelled attempt cannot return', async () => {
    const status = Promise.withResolvers<{ totp_count: number }>()
    mockGetMfaStatus.mockReturnValueOnce(status.promise)

    submitDeletion()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.getByLabelText(/Type/)).toHaveValue('delete my account')

    status.resolve({ totp_count: 0 })
    await answerConfirmation('Close MFA')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled())
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(mockDeleteUser).not.toHaveBeenCalled()
  })

  it('keeps the typed phrase when the member cancels the confirmation', async () => {
    submitDeletion()
    await answerConfirmation('Close MFA')

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Delete my account' })).toBeEnabled(),
    )
    expect(screen.getByLabelText(/Type/)).toHaveValue('delete my account')
    expect(mockDeleteUser).not.toHaveBeenCalled()
  })
})
