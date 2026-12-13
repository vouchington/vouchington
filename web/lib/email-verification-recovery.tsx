'use client'

import { useCallback, useMemo, useRef, useState, type ReactNode, type ComponentProps } from 'react'
import { toast } from 'sonner'
import type { EmailVerificationRecoveryDialog as RecoveryDialog } from '@/components/my/email-verification-recovery-dialog'
import dynamic from 'next/dynamic'
import { DialogLoadError } from '@/components/shared/dialog-load-error'
import { ErrorBoundary } from '@/components/ui/error-boundary'
import { EmailVerificationRecoveryContext } from './email-verification-recovery-context'

const EmailVerificationRecoveryDialog = dynamic<ComponentProps<typeof RecoveryDialog>>(
  () =>
    import('@/components/my/email-verification-recovery-dialog').then(
      m => m.EmailVerificationRecoveryDialog,
    ),
  { loading: () => null },
)

export function EmailVerificationRecoveryProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const onVerifiedRef = useRef<(() => void) | undefined>(undefined)
  const openEmailVerificationRecovery = useCallback((options?: { onVerified?: () => void }) => {
    onVerifiedRef.current = options?.onVerified
    setOpen(true)
  }, [])
  const contextValue = useMemo(
    () => ({ openEmailVerificationRecovery }),
    [openEmailVerificationRecovery],
  )

  return (
    <EmailVerificationRecoveryContext value={contextValue}>
      {children}
      {open && (
        <ErrorBoundary fallback={<DialogLoadError onOpenChange={setOpen} />}>
          <EmailVerificationRecoveryDialog
            open={open}
            onOpenChange={setOpen}
            onVerified={() => {
              setOpen(false)
              toast.success('Email verified. Try your action again.')
              onVerifiedRef.current?.()
              onVerifiedRef.current = undefined
            }}
          />
        </ErrorBoundary>
      )}
    </EmailVerificationRecoveryContext>
  )
}
