'use client'

import { useState } from 'react'
import { useLoadingIds } from '@/hooks/use-loading-ids'
import {
  getMyIdentityVerificationSessionUrl,
  startMyIdentityVerificationCheckout,
} from '@/lib/api/client/identity-verification'
import {
  isEmailVerificationRequired,
  useEmailVerificationRecovery,
} from '@/lib/email-verification-recovery-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error/on-error'

/** Starts or continues an identity check by sending the person to the page that runs it. */
export function useVerificationRedirect() {
  const t = useTranslations()
  const { runWithLoadingId, loadingIds } = useLoadingIds()
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const emailRecovery = useEmailVerificationRecovery()

  function showVerificationError(err: unknown, fallback: string) {
    setErrorMessage(onError(err, { fallback, display: 'inline' }))
  }

  async function handleStartVerification() {
    setErrorMessage(null)
    await runWithLoadingId('start-verification', async () => {
      try {
        const { url } = await startMyIdentityVerificationCheckout()
        window.location.href = url
      } catch (err) {
        if (isEmailVerificationRequired(err)) emailRecovery?.openEmailVerificationRecovery()
        else showVerificationError(err, t('shared.requestError.startVerification'))
      }
    })
  }

  async function handleContinueVerification() {
    setErrorMessage(null)
    await runWithLoadingId('continue-verification', async () => {
      try {
        const { url } = await getMyIdentityVerificationSessionUrl()
        window.location.href = url
      } catch (err) {
        showVerificationError(err, t('shared.requestError.retrieveVerification'))
      }
    })
  }

  return { errorMessage, loadingIds, handleStartVerification, handleContinueVerification }
}
