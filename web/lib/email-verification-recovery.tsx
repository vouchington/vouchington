'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type ComponentProps,
} from 'react'
import { toast } from 'sonner'
import type { EmailVerificationRecoveryDialog as RecoveryDialog } from '@/components/my/email-verification-recovery-dialog'
import dynamic from 'next/dynamic'
import { DialogLoadError } from '@/components/shared/dialog-load-error'
import { ErrorBoundary } from '@/components/ui/error-boundary'
import { useOptionalAuth } from '@/lib/auth/context'
import { preloadDialogsWhenIdle } from './preload-dialog'
import { EmailVerificationRecoveryContext } from './email-verification-recovery-context'

// The lazy component and the idle preload share this one import function.
const importEmailVerificationRecoveryDialog = () =>
  import('@/components/my/email-verification-recovery-dialog').then(
    m => m.EmailVerificationRecoveryDialog,
  )

const EmailVerificationRecoveryDialog = dynamic<ComponentProps<typeof RecoveryDialog>>(
  importEmailVerificationRecoveryDialog,
  { loading: () => null },
)

export function EmailVerificationRecoveryProvider({ children }: { children: ReactNode }) {
  const t = useTranslations()
  const [open, setOpen] = useState(false)
  const isSignedIn = Boolean(useOptionalAuth()?.currentUser)
  const onVerifiedRef = useRef<(() => void) | undefined>(undefined)
  const openEmailVerificationRecovery = useCallback((options?: { onVerified?: () => void }) => {
    onVerifiedRef.current = options?.onVerified
    setOpen(true)
  }, [])
  // Only a signed-in viewer can need recovery, so a visitor never downloads the chunk.
  useEffect(
    () =>
      isSignedIn ? preloadDialogsWhenIdle([importEmailVerificationRecoveryDialog]) : undefined,
    [isSignedIn],
  )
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
              toast.success(t('extracted.actions.emailVerifiedTryYourActionAgain_9498f5ea'))
              onVerifiedRef.current?.()
              onVerifiedRef.current = undefined
            }}
          />
        </ErrorBoundary>
      )}
    </EmailVerificationRecoveryContext>
  )
}
