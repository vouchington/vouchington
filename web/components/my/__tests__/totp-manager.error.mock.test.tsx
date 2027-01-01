import { useFreshAuthenticationMock } from '@/test-helpers/components/my/mfa-reauth-dialog.mock-support'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn<() => void>() }))

vi.mock(
  import('next/navigation'),
  () => ({ useRouter: () => ({ refresh }) }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/components/my/use-fresh-authentication'), () => ({
  useFreshAuthentication: useFreshAuthenticationMock,
}))
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  clickSubmit,
  confirmRemove,
  enterOtp,
  expectToast,
  expectToastAbsent,
  mfaManagerStatus,
  mfaReauthRequiredError,
  renameAndSave,
  toastMock,
} from '@/test-helpers/components/my/mfa-manager-error-cases'

vi.mock(
  import('qrcode.react'),
  () =>
    ({
      QRCodeSVG: () => <svg />,
    }) as unknown as typeof import('qrcode.react'),
)

vi.mock(import('@/lib/api/client'), () => ({
  setupTotp: vi.fn<VitestLooseMock>(),
  verifyTotpSetup: vi.fn<VitestLooseMock>(),
  renameTotpAuthenticator: vi.fn<VitestLooseMock>(),
  deleteTotpAuthenticator: vi.fn<VitestLooseMock>(),
  getTotpAuthenticatorsClient: vi.fn<VitestLooseMock>(),
}))

import { TotpManager } from '../totp-manager'
import {
  deleteTotpAuthenticator,
  renameTotpAuthenticator,
  setupTotp,
  verifyTotpSetup,
} from '@/lib/api/client'
import type { ListResponse } from '@/types/api-responses'
import type { TotpAuthenticator } from '@/types/user'

const mockSetupTotp = vi.mocked(setupTotp)
const mockVerifyTotpSetup = vi.mocked(verifyTotpSetup)
const mockRename = vi.mocked(renameTotpAuthenticator)
const mockDelete = vi.mocked(deleteTotpAuthenticator)

function makeAuth(id: string, name = 'My App'): TotpAuthenticator {
  return {
    id,
    name,
    created_at: new Date().toISOString(),
  } as TotpAuthenticator
}

function page(results: TotpAuthenticator[]): ListResponse<TotpAuthenticator> {
  return { results, page_info: { has_next_page: false, end_cursor: null, start_cursor: null } }
}

const assertions = {
  expect: (run: () => void | Promise<void>) => run(),
}

describe('TotpManager error handling', () => {
  beforeEach(() => {
    refresh.mockClear()
    vi.clearAllMocks()
  })

  it('reports start-setup failures via onError fallback', async () => {
    mockSetupTotp.mockRejectedValueOnce(new Error('Setup failed'))
    render(
      <TotpManager
        initialData={page([])}
        mfaStatus={mfaManagerStatus}
      />,
    )
    clickSubmit(/add authenticator/i)
    await assertions.expect(() => expectToast(toastMock, 'error', 'Failed to start setup'))
  })

  it('reports verify-setup failures via onError fallback', async () => {
    mockSetupTotp.mockResolvedValueOnce({
      authenticator: makeAuth('totp-new'),
      secret: 'ABCDEF',
      uri: 'otpauth://totp/test',
    } as never)
    mockVerifyTotpSetup.mockRejectedValueOnce(new Error('Bad code'))
    render(
      <TotpManager
        initialData={page([])}
        mfaStatus={mfaManagerStatus}
      />,
    )
    clickSubmit(/add authenticator/i)
    await enterOtp('123456')
    await assertions.expect(() => expectToast(toastMock, 'error', 'Failed to verify code'))
  })

  it.each(['setup', 'verification'])(
    'shows how to recover when the authenticator cap rejects %s',
    async rejectedStep => {
      const capacity = Object.assign(new Error('capacity'), {
        code: 'TOTP_AUTHENTICATOR_LIMIT_REACHED',
      })
      if (rejectedStep === 'setup') mockSetupTotp.mockRejectedValueOnce(capacity)
      else {
        mockSetupTotp.mockResolvedValueOnce({
          authenticator: makeAuth('totp-new'),
          secret: 'ABCDEF',
          uri: 'otpauth://totp/test',
        } as never)
        mockVerifyTotpSetup.mockRejectedValueOnce(capacity)
      }
      render(
        <TotpManager
          initialData={page([])}
          mfaStatus={mfaManagerStatus}
        />,
      )
      clickSubmit(/add authenticator/i)
      if (rejectedStep === 'verification') await enterOtp('123456')
      await assertions.expect(() =>
        expectToast(
          toastMock,
          'error',
          'You have reached the limit for authenticator apps. Remove one before adding another.',
        ),
      )
    },
  )

  it('keeps the setup code field enabled while a code is checked', async () => {
    mockSetupTotp.mockResolvedValueOnce({
      authenticator: makeAuth('totp-new'),
      secret: 'ABCDEF',
      uri: 'otpauth://totp/test',
    } as never)
    const verify = Promise.withResolvers<never>()
    mockVerifyTotpSetup.mockReturnValueOnce(verify.promise)
    render(
      <TotpManager
        initialData={page([])}
        mfaStatus={mfaManagerStatus}
      />,
    )
    clickSubmit(/add authenticator/i)
    await enterOtp('123456')

    const input = screen.getByLabelText(/enter the 6-digit code/i)
    await waitFor(() => expect(input).toHaveAttribute('readonly'))
    // A disabled field would lose the focus, so a rejected code could not be retyped at once.
    expect(input).toBeEnabled()
    verify.reject(new Error('Rejected code'))
    await waitFor(() => expect(input).not.toHaveAttribute('readonly'))
  })

  it('can confirm again after its setup proof expires without losing the authenticator secret', async () => {
    mockSetupTotp.mockResolvedValueOnce({
      authenticator: makeAuth('totp-new'),
      secret: 'ABCDEF',
      uri: 'otpauth://totp/test',
    } as never)
    mockVerifyTotpSetup.mockRejectedValueOnce(await mfaReauthRequiredError())
    render(
      <TotpManager
        initialData={page([])}
        mfaStatus={mfaManagerStatus}
      />,
    )

    clickSubmit(/add authenticator/i)
    await enterOtp('123456')
    await waitFor(() => expect(screen.getByRole('button', { name: /^Confirm$/ })).toBeVisible())
    expect(screen.getByText('ABCDEF')).toBeVisible()
    expect(mockSetupTotp).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: /^Confirm$/ }))
    await screen.findByText(/Enter the 6-digit code/i)
    expect(mockSetupTotp).toHaveBeenCalledTimes(1)
  })

  it('locks the new name while it is being saved', async () => {
    const rename = Promise.withResolvers<never>()
    mockRename.mockReturnValueOnce(rename.promise)
    render(
      <TotpManager
        initialData={page([makeAuth('a-1')])}
        mfaStatus={mfaManagerStatus}
      />,
    )
    renameAndSave(/rename authenticator/i, 'Updated')

    const input = screen.getByLabelText(/rename authenticator/i)
    await waitFor(() => expect(input).toBeDisabled())
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    rename.reject(new Error('Rename failed'))
    await waitFor(() => expect(input).toBeEnabled())
    expect(input).toHaveValue('Updated')
  })

  it('reports rename failures via onError fallback', async () => {
    mockRename.mockRejectedValueOnce(new Error('Rename failed'))
    render(
      <TotpManager
        initialData={page([makeAuth('a-1')])}
        mfaStatus={mfaManagerStatus}
      />,
    )
    renameAndSave(/rename authenticator/i, 'Updated')
    await assertions.expect(() => expectToast(toastMock, 'error', 'Failed to rename authenticator'))
  })

  it('reports remove failures via onError fallback', async () => {
    mockDelete.mockRejectedValueOnce(new Error('Delete failed'))
    render(
      <TotpManager
        initialData={page([makeAuth('a-1'), makeAuth('a-2')])}
        mfaStatus={mfaManagerStatus}
      />,
    )
    await confirmRemove()
    await assertions.expect(() => expectToast(toastMock, 'error', 'Failed to remove authenticator'))
  })

  it('emits onSuccess on successful verify-setup', async () => {
    mockSetupTotp.mockResolvedValueOnce({
      authenticator: makeAuth('totp-new'),
      secret: 'ABCDEF',
      uri: 'otpauth://totp/test',
    } as never)
    mockVerifyTotpSetup.mockResolvedValueOnce({ authenticator: makeAuth('totp-new') } as never)
    render(
      <TotpManager
        initialData={page([])}
        mfaStatus={mfaManagerStatus}
      />,
    )
    clickSubmit(/add authenticator/i)
    await enterOtp('123456')
    await assertions.expect(() =>
      expectToast(toastMock, 'success', 'Authenticator added successfully'),
    )
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('emits onSuccess on successful rename', async () => {
    mockRename.mockResolvedValueOnce(undefined as never)
    render(
      <TotpManager
        initialData={page([makeAuth('a-1')])}
        mfaStatus={mfaManagerStatus}
      />,
    )
    renameAndSave(/rename authenticator/i, 'Updated')
    await assertions.expect(() => expectToast(toastMock, 'success', 'Authenticator renamed'))
  })

  it('emits onSuccess on successful remove', async () => {
    mockDelete.mockResolvedValueOnce(undefined as never)
    render(
      <TotpManager
        initialData={page([makeAuth('a-1'), makeAuth('a-2')])}
        mfaStatus={mfaManagerStatus}
      />,
    )
    await confirmRemove()
    await assertions.expect(() => expectToast(toastMock, 'success', 'Authenticator removed'))
  })

  it('opens reauth dialog when remove returns MFA_REAUTH_REQUIRED', async () => {
    mockDelete.mockRejectedValueOnce(await mfaReauthRequiredError())
    render(
      <TotpManager
        initialData={page([makeAuth('a-1'), makeAuth('a-2')])}
        mfaStatus={mfaManagerStatus}
      />,
    )
    await confirmRemove()
    await assertions.expect(() =>
      expectToastAbsent(toastMock, 'error', 'Failed to remove authenticator'),
    )
  })
})
