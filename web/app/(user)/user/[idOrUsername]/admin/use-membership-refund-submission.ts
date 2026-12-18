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
  setReconciliationRetryAt: (value: number | null) => void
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
    setReconciliationRetryAt,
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
    setReconciliationRetryAt(null)
    resetForm()
    startTransition(() => refresh())
    onReload()
  }, [actorUserId, attemptRef, onReload, refresh, resetForm, setReconciliationRetryAt, userId])

  const submitAttempt = useCallback(
    async (attempt: MembershipRefundAttempt) => {
      setIsSubmitting(true)
      try {
        const response = await submitMembershipRefundAttempt(attempt)
        if (response.outcome === 'reconciling') {
          const pendingAttempt = persistPendingRefundAttempt(
            { actorUserId, targetUserId: userId },
            attempt,
            response.retry_after_seconds,
          )
          attemptRef.current = pendingAttempt
          setReconciliationRetryAt(pendingAttempt.reconciliationRetryAt)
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
          case 'pending': {
            const pendingAttempt = persistPendingRefundAttempt(
              { actorUserId, targetUserId: userId },
              attempt,
              300,
            )
            attemptRef.current = pendingAttempt
            setReconciliationRetryAt(pendingAttempt.reconciliationRetryAt)
            if (reconciliationRetryAt === null) {
              toast.warning(
                t(
                  'extracted.admin.membershipRefundForm.refundReconciliationIsContinuingAutomatically_c4dc814d',
                ),
              )
            }
            return
          }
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
          setReconciliationRetryAt(pendingAttempt.reconciliationRetryAt)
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
      setReconciliationRetryAt,
      t,
      userId,
    ],
  )

  useEffect(() => {
    const attempt = attemptRef.current
    if (reconciliationRetryAt === null || !attempt) return undefined
    // timer-allow: Reconcile a pending refund at the server retry time.
    const timer = window.setTimeout(
      () => {
        setReconciliationRetryAt(null)
        void submitAttempt(attempt)
      },
      Math.max(0, reconciliationRetryAt - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [attemptRef, reconciliationRetryAt, setReconciliationRetryAt, submitAttempt])

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (reconciliationRetryAt !== null) return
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
