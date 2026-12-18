import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useEmailVerificationRecovery } from '../email-verification-recovery-context'
import { EmailVerificationRecoveryProvider } from '../email-verification-recovery'

const { mockOptionalAuth, dialogImportReadMock, toastSuccessMock } = vi.hoisted(() => ({
  mockOptionalAuth: vi.fn<() => { currentUser: { id: string } | null }>(),
  dialogImportReadMock: vi.fn<VitestLooseMock>(),
  toastSuccessMock: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('@/lib/auth/context'),
  () =>
    ({
      useOptionalAuth: mockOptionalAuth,
    }) as unknown as typeof import('@/lib/auth/context'),
)
vi.mock(
  import('sonner'),
  () => ({ toast: { success: toastSuccessMock } }) as unknown as typeof import('sonner'),
)
vi.mock(
  import('@/components/my/email-verification-recovery-dialog'),
  () =>
    ({
      // Each read means the dialog's import function ran, for lazy load or for preload.
      get EmailVerificationRecoveryDialog() {
        dialogImportReadMock()
        return ({ onVerified, open }: { onVerified: () => void; open: boolean }) =>
          open ? (
            <button
              type='button'
              onClick={onVerified}
            >
              Complete verification
            </button>
          ) : null
      },
    }) as unknown as typeof import('@/components/my/email-verification-recovery-dialog'),
)

function RecoveryConsumer({ onVerified }: { onVerified?: () => void }) {
  const { openEmailVerificationRecovery } = useEmailVerificationRecovery()!
  return (
    <button
      type='button'
      onClick={() => openEmailVerificationRecovery({ onVerified })}
    >
      Recover
    </button>
  )
}

describe('EmailVerificationRecoveryProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockOptionalAuth.mockReturnValue({ currentUser: { id: 'u1' } })
  })

  it('does not import the dialog chunk for a signed-out visitor', async () => {
    mockOptionalAuth.mockReturnValue({ currentUser: null })
    const requestIdle = vi.fn<(callback: () => void) => number>(() => 1)
    vi.stubGlobal('requestIdleCallback', requestIdle)
    vi.stubGlobal('cancelIdleCallback', vi.fn<VitestLooseMock>())
    try {
      render(
        <EmailVerificationRecoveryProvider>
          <RecoveryConsumer />
        </EmailVerificationRecoveryProvider>,
      )
      expect(requestIdle).not.toHaveBeenCalled()
      expect(dialogImportReadMock).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('preloads the dialog chunk for a signed-in viewer when idle, without mounting it', async () => {
    const requestIdle = vi.fn<(callback: () => void) => number>(() => 1)
    vi.stubGlobal('requestIdleCallback', requestIdle)
    vi.stubGlobal('cancelIdleCallback', vi.fn<VitestLooseMock>())
    try {
      render(
        <EmailVerificationRecoveryProvider>
          <RecoveryConsumer />
        </EmailVerificationRecoveryProvider>,
      )
      expect(dialogImportReadMock).not.toHaveBeenCalled()

      await act(async () => {
        for (const [callback] of requestIdle.mock.calls) callback()
      })

      expect(dialogImportReadMock).toHaveBeenCalled()
      expect(screen.queryByRole('button', { name: 'Complete verification' })).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('opens recovery, reports success, and invokes the completion callback once', async () => {
    const onVerified = vi.fn<VitestLooseMock>()
    render(
      <EmailVerificationRecoveryProvider>
        <RecoveryConsumer onVerified={onVerified} />
      </EmailVerificationRecoveryProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Recover' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Complete verification' }))

    expect(toastSuccessMock).toHaveBeenCalledWith('Email verified. Try your action again.')
    expect(onVerified).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: 'Complete verification' })).toBeNull()
  })

  it('allows recovery without a completion callback', async () => {
    render(
      <EmailVerificationRecoveryProvider>
        <RecoveryConsumer />
      </EmailVerificationRecoveryProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Recover' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Complete verification' }))
    expect(toastSuccessMock).toHaveBeenCalledOnce()
  })
})
