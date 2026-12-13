import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useEmailVerificationRecovery } from '../email-verification-recovery-context'
import { EmailVerificationRecoveryProvider } from '../email-verification-recovery'

// Vitest resolves next/dynamic to the Pages Router. Exercise the App Router's lazy import.
vi.mock(import('next/dynamic'), async () => ({
  default: (
    await vi.importActual<typeof import('next/dynamic')>('next/dist/shared/lib/app-dynamic')
  ).default,
}))

vi.mock(import('@/components/my/email-verification-recovery-dialog'), () => {
  throw new Error('Failed to download the verification dialog')
})

function DraftForm() {
  const { openEmailVerificationRecovery } = useEmailVerificationRecovery()!
  return (
    <>
      <input aria-label='Draft' />
      <button
        type='button'
        onClick={() => openEmailVerificationRecovery()}
      >
        Recover
      </button>
    </>
  )
}

describe('EmailVerificationRecoveryProvider', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('keeps the draft mounted when the verification dialog download fails', async () => {
    // React logs errors handled by an error boundary in dev mode.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.fn<() => void>()
    vi.stubGlobal('location', { reload })
    render(
      <EmailVerificationRecoveryProvider>
        <DraftForm />
      </EmailVerificationRecoveryProvider>,
    )
    const draft = screen.getByRole('textbox', { name: 'Draft' })
    fireEvent.change(draft, { target: { value: 'Unsubmitted text' } })
    fireEvent.click(screen.getByRole('button', { name: 'Recover' }))

    expect(
      await screen.findByRole('dialog', { name: 'Couldn’t open this dialog' }),
    ).toHaveAccessibleDescription('Reload the page to try again. You’ll lose any unsaved changes.')
    expect(draft).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('Unsubmitted text')
    expect(reload).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Recover' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Reload page' }))
    expect(reload).toHaveBeenCalledOnce()
  })
})
