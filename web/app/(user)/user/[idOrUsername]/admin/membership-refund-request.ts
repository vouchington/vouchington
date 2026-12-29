import onError from '@/lib/on-error'
import type { useTranslations } from '@/lib/i18n/use-translations'
import { ApiError } from '@vouchington/api-client'
import type { CreateMembershipRefundBody } from '@/lib/api/client/memberships'
import type { RefundableCharge } from '@/types/api-responses'
import type { MembershipRefundFormState } from './membership-refund-form.types.ts'
import { normalizeLocalizedMajorUnitDraft } from '@vouchington/utils/money-format'
import { parseMajorUnitsToMoney } from '@ts-shared/money'

export type RefundRequest = Omit<CreateMembershipRefundBody, 'idempotency_key'>

export function createRefundRequest(
  userId: string,
  charge: RefundableCharge,
  form: MembershipRefundFormState,
  locale: string,
): RefundRequest {
  const amount = form.amountStr
    ? parseMajorUnitsToMoney(
        normalizeLocalizedMajorUnitDraft(form.amountStr, locale),
        charge.amount.currency,
      )
    : undefined
  if (amount && amount.amount <= 0) {
    throw new RangeError('Refund amount must be greater than zero')
  }
  return {
    user_id: userId,
    charge_id: charge.charge_id,
    payment_intent_id: charge.payment_intent_id,
    invoice_id: charge.invoice_id,
    reason: form.reason,
    cancel: form.cancel,
    amount,
    note: form.note.trim() || null,
  }
}

export function isDefiniteRefundRejection(error: unknown, firstSubmission: boolean): boolean {
  if (!(error instanceof ApiError)) return false
  // A generic 409 can mean this key already belongs to an operation.
  if (error.status === 409) {
    return (
      error.code === 'MEMBERSHIP_REFUND_LIMIT_REACHED' ||
      error.code === 'MEMBERSHIP_REFUND_CHARGE_UNAVAILABLE' ||
      error.code === 'MEMBERSHIP_REFUND_CLOSED'
    )
  }
  // Auth and validation can reject a replay before looking up the original operation.
  return firstSubmission && [400, 401, 403, 404, 422].includes(error.status)
}

export function refundErrorMessage(error: unknown, t: ReturnType<typeof useTranslations>): string {
  if (error instanceof ApiError) {
    if (error.code === 'MEMBERSHIP_REFUND_STOPPED') return t('shared.membershipRefundStopped')
    if (error.code === 'MEMBERSHIP_REFUND_CLOSED') return t('shared.membershipRefundClosed')
    if (error.code === 'MEMBERSHIP_REFUND_CHARGE_UNAVAILABLE')
      return t('shared.membershipRefundChargeUnavailable')
    if (error.code === 'MEMBERSHIP_REFUND_LIMIT_REACHED') return t('shared.membershipRefundLimit')
    if (error.code === 'MEMBERSHIP_REFUND_PENDING_LIMIT_REACHED')
      return t('extracted.admin.membershipRefundForm.refundPendingLimit')
  }
  return onError(error, {
    display: 'inline',
    fallback: t('extracted.admin.membershipRefundForm.failedToIssueRefund_9a1c4e77'),
  })
}
