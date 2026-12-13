import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useEmailVerificationRecovery } from '../email-verification-recovery-context'
import { EmailVerificationRecoveryProvider } from '../email-verification-recovery'

const { dialogImportReadMock, toastSuccessMock } = vi.hoisted(() => ({
  dialogImportReadMock: vi.fn<VitestLooseMock>(),
  toastSuccessMock: vi.fn<VitestLooseMock>(),
}))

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
  beforeEach(() => vi.clearAllMocks())

  it('preloads the dialog chunk when idle without mounting the dialog', async () => {
    const idleCallbacks: Array<() => void> = []
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => idleCallbacks.push(callback))
    vi.stubGlobal('cancelIdleCallback', vi.fn<VitestLooseMock>())
    try {
      render(
        <EmailVerificationRecoveryProvider>
          <RecoveryConsumer />
        </EmailVerificationRecoveryProvider>,
      )
      expect(dialogImportReadMock).not.toHaveBeenCalled()

      await act(async () => {
        for (const callback of idleCallbacks) callback()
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
