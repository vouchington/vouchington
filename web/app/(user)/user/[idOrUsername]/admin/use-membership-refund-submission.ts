'use client'

import { ApiError } from '@vouchington/api-client'
import {
  useCallback,
  useEffect,
  useState,
  useTransition,
  type SubmitEvent,
  type RefObject,
} from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  clearMembershipRefundAttempt,
  MAX_AUTOMATIC_REFUND_RETRIES,
  persistMembershipRefundAttempt,
  persistPendingRefundAttempt,
  prepareMembershipRefundAttempt,
  submitMembershipRefundAttempt,
  type MembershipRefundAttempt,
} from './membership-refund-attempt.ts'
import { createRefundRequest } from './membership-refund-request.ts'
import type { MembershipRefundFormState } from './membership-refund-form.types.ts'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import type { RefundableCharge } from '@/types/api-responses'

export function useMembershipRefundSubmission(options: {
  actorUserId: string
  userId: string
  selectedCharge: RefundableCharge
  formState: MembershipRefundFormState
  reconciliationRetryAt: number | null
  attemptRef: RefObject<MembershipRefundAttempt | null>
  setPendingAttempt: (value: MembershipRefundAttempt | null) => void
  resetForm: () => void
  onReload: () => void
}) {
  const {
    actorUserId,
    userId,
    selectedCharge,
    formState,
    reconciliationRetryAt,
    attemptRef,
    setPendingAttempt,
    resetForm,
    onReload,
  } = options
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const { refresh } = useRouter()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isPending, startTransition] = useTransition()
  const finishTerminalRefundAttempt = useCallback(() => {
    clearMembershipRefundAttempt({ actorUserId, targetUserId: userId })
    attemptRef.current = null
    setPendingAttempt(null)
    resetForm()
    startTransition(() => refresh())
    onReload()
  }, [actorUserId, attemptRef, onReload, refresh, resetForm, setPendingAttempt, userId])

  const submitAttempt = useCallback(
    async (attempt: MembershipRefundAttempt) => {
      setIsSubmitting(true)
      try {
        const response = await submitMembershipRefundAttempt(attempt)
        if (response.outcome === 'reconciling' || response.cancellation_status === 'pending') {
          const pendingAttempt = persistPendingRefundAttempt(
            { actorUserId, targetUserId: userId },
            attempt,
            response.outcome === 'reconciling' ? response.retry_after_seconds : 300,
          )
          attemptRef.current = pendingAttempt
          setPendingAttempt(pendingAttempt)
          if (reconciliationRetryAt === null) {
            toast.warning(
              t(
                'extracted.admin.membershipRefundForm.refundReconciliationIsContinuingAutomatically_c4dc814d',
              ),
            )
          }
          return
        }
        switch (response.cancellation_status) {
          case 'completed':
            toast.success(
              t('extracted.admin.membershipRefundForm.refundIssuedAndAccessRevoked_7d3e9a41'),
            )
            finishTerminalRefundAttempt()
            return
          case 'not_requested':
            toast.success(t('extracted.admin.membershipRefundForm.goodwillRefundIssued_2b6f1c90'))
            finishTerminalRefundAttempt()
            return
          default: {
            const unsupportedStatus: never = response.cancellation_status
            throw new Error(`Unsupported refund cancellation status: ${String(unsupportedStatus)}`)
          }
        }
      } catch (err) {
        if (attempt.reconciliationRetryAt !== null) {
          const pendingAttempt = persistPendingRefundAttempt(
            { actorUserId, targetUserId: userId },
            attempt,
            300,
          )
          attemptRef.current = pendingAttempt
          setPendingAttempt(pendingAttempt)
        }
        toast.error(
          err instanceof ApiError && err.code === 'MEMBERSHIP_REFUND_LIMIT_REACHED'
            ? t('shared.membershipRefundLimit')
            : err instanceof Error
              ? err.message
              : t('extracted.admin.membershipRefundForm.failedToIssueRefund_9a1c4e77'),
        )
      } finally {
        setIsSubmitting(false)
      }
    },
    [
      attemptRef,
      actorUserId,
      finishTerminalRefundAttempt,
      reconciliationRetryAt,
      setPendingAttempt,
      t,
      userId,
    ],
  )

  useEffect(() => {
    const attempt = attemptRef.current
    if (
      isSubmitting ||
      reconciliationRetryAt === null ||
      !attempt ||
      attempt.automaticRetries >= MAX_AUTOMATIC_REFUND_RETRIES
    )
      return undefined

    let timer: number | undefined
    const schedule = () => {
      window.clearTimeout(timer)
      if (document.hidden) return
      // timer-allow: Reconcile at the server retry time or after the local 300-second fallback.
      timer = window.setTimeout(
        () => {
          if (document.hidden || attemptRef.current !== attempt) return
          const retry = { ...attempt, automaticRetries: attempt.automaticRetries + 1 }
          attemptRef.current = retry
          persistMembershipRefundAttempt({ actorUserId, targetUserId: userId }, retry)
          void submitAttempt(retry)
        },
        Math.max(0, reconciliationRetryAt - Date.now()),
      )
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      document.removeEventListener('visibilitychange', schedule)
      window.clearTimeout(timer)
    }
  }, [actorUserId, attemptRef, isSubmitting, reconciliationRetryAt, submitAttempt, userId])

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (reconciliationRetryAt !== null) {
      const attempt = attemptRef.current
      if (
        !isSubmitting &&
        attempt?.automaticRetries === MAX_AUTOMATIC_REFUND_RETRIES &&
        Date.now() >= reconciliationRetryAt
      )
        await submitAttempt(attempt)
      return
    }
    const request = createRefundRequest(userId, selectedCharge, formState, uiLocale)
    const attempt = prepareMembershipRefundAttempt(
      { actorUserId, targetUserId: userId },
      attemptRef.current,
      request,
      null,
    )
    attemptRef.current = attempt
    await submitAttempt(attempt)
  }
  return { handleSubmit, isBusy: isPending || isSubmitting }
}
