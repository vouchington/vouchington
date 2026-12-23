import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MfaReauthDialogMock } from '@/test-helpers/components/my/mfa-reauth-dialog.mock-support'

const { mockDecide, mockOnError } = vi.hoisted(() => ({
  mockDecide: vi.fn<VitestLooseMock>(),
  mockOnError: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/oauth-authorization'), () => ({
  decideOAuthAuthorizationRequest: mockDecide,
}))

vi.mock(import('@/lib/on-error'), () => ({
  default: mockOnError,
  onSuccess: vi.fn<() => void>(),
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
      getMfaStatusClient: vi.fn<VitestLooseMock>().mockResolvedValue({ totp_count: 0 }),
    }) as unknown as typeof import('@/lib/api/client'),
)

import { ConsentActions } from './consent-actions'

async function approveAndConfirm() {
  fireEvent.click(screen.getByRole('button', { name: 'Allow access' }))
  await waitFor(() =>
    expect(screen.getByTestId('mfa-reauth-dialog')).toHaveAttribute('data-open', 'true'),
  )
  expect(mockDecide).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Verify MFA' }))
}

describe('ConsentActions', () => {
  beforeEach(() => vi.clearAllMocks())

  it('connects nothing when the member cancels the confirmation', async () => {
    render(<ConsentActions requestId='request-1' />)

    fireEvent.click(screen.getByRole('button', { name: 'Allow access' }))
    await waitFor(() =>
      expect(screen.getByTestId('mfa-reauth-dialog')).toHaveAttribute('data-open', 'true'),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Close MFA' }))

    await waitFor(() => expect(screen.getByRole('button', { name: 'Allow access' })).toBeEnabled())
    expect(mockDecide).not.toHaveBeenCalled()
  })

  it('locks both decisions while approval is pending', async () => {
    mockDecide.mockReturnValue(new Promise(() => {}))
    render(<ConsentActions requestId='request-1' />)

    await approveAndConfirm()

    await waitFor(() =>
      expect(mockDecide).toHaveBeenCalledWith('request-1', 'approve', 'reauth-token'),
    )
    expect(screen.getByRole('button', { name: 'Allow access' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Deny' })).toBeDisabled()
  })

  it('reports a failed denial and lets the user retry', async () => {
    const error = new Error('network failed')
    mockDecide.mockRejectedValueOnce(error)
    render(<ConsentActions requestId='request-1' />)

    fireEvent.click(screen.getByRole('button', { name: 'Deny' }))

    await waitFor(() => expect(mockOnError).toHaveBeenCalledWith(error, expect.any(Object)))
    expect(screen.getByRole('button', { name: 'Allow access' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Deny' })).toBeEnabled()
  })

  it('redirects to the authorization result after approval', async () => {
    mockDecide.mockResolvedValue({ redirect_uri: 'https://client.voucha.ai/callback?code=code-1' })
    render(<ConsentActions requestId='request-1' />)

    await approveAndConfirm()

    await waitFor(() =>
      expect(mockDecide).toHaveBeenCalledWith('request-1', 'approve', 'reauth-token'),
    )
    expect(mockOnError).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Allow access' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Deny' })).toBeDisabled()
  })
})
