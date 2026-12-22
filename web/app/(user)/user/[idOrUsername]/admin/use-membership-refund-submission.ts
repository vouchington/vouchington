'use client'

import { useCallback, useEffect, useState, useRef, useTransition, type SubmitEvent } from 'react'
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
import {
  createRefundRequest,
  isDefiniteRefundRejection,
  refundErrorMessage,
} from './membership-refund-request.ts'
import type { RefundableCharge } from '@/types/api-responses'
import type { MembershipRefundFormState } from './membership-refund-form.types.ts'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'

export function useMembershipRefundSubmission(options: {
  actorUserId: string
  userId: string
  selectedCharge: RefundableCharge | undefined
  formState: MembershipRefundFormState
  reconciliationRetryAt: number | null
  attemptRef: React.RefObject<MembershipRefundAttempt | null>
  setPendingAttempt: (value: MembershipRefundAttempt | null) => void
  onInvalidAmount: () => void
  resetForm: () => void
  onReload: () => void
}) {
  const {
    actorUserId,
    userId,
    reconciliationRetryAt,
    attemptRef,
    setPendingAttempt,
    resetForm,
    onReload,
  } = options
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const { refresh } = useRouter()
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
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
      const keepPending = (retryAfterSeconds: number) => {
        const pending = persistPendingRefundAttempt(
          { actorUserId, targetUserId: userId },
          attempt,
          retryAfterSeconds,
        )
        attemptRef.current = pending
        setPendingAttempt(pending)
      }
      setIsSubmitting(true)
      try {
        const response = await submitMembershipRefundAttempt(attempt)
        if (!mounted.current) return
        if (response.outcome === 'reconciling' || response.cancellation_status === 'pending') {
          keepPending(response.outcome === 'reconciling' ? response.retry_after_seconds : 300)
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
        if (!mounted.current) return
        if (isDefiniteRefundRejection(err, attempt.reconciliationRetryAt === null)) {
          clearMembershipRefundAttempt({ actorUserId, targetUserId: userId })
          attemptRef.current = null
          setPendingAttempt(null)
        } else {
          keepPending(300)
        }
        toast.error(refundErrorMessage(err, t))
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
    const { selectedCharge, formState } = options
    if (!selectedCharge || attemptRef.current || isPending || isSubmitting) return
    let request
    try {
      request = createRefundRequest(userId, selectedCharge, formState, uiLocale)
    } catch (err) {
      if (!(err instanceof RangeError || err instanceof TypeError)) throw err
      options.onInvalidAmount()
      return
    }
    const attempt = prepareMembershipRefundAttempt({ actorUserId, targetUserId: userId }, request)
    if (!attempt) {
      toast.error(t('extracted.admin.membershipRefundForm.refundNotSent'))
      return
    }
    attemptRef.current = attempt
    setPendingAttempt(attempt)
    await submitAttempt(attempt)
  }
  return { handleSubmit, isBusy: isPending || isSubmitting }
}
