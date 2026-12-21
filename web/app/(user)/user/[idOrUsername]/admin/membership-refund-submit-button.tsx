'use client'

import { useCountdown } from '@/hooks/use-countdown'
import {
  MAX_AUTOMATIC_REFUND_RETRIES,
  type MembershipRefundAttempt,
} from './membership-refund-attempt.ts'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'

export function MembershipRefundSubmitButton({
  cancel,
  pendingAttempt,
  disabled,
}: {
  cancel: boolean
  pendingAttempt: MembershipRefundAttempt | null
  disabled: boolean
}) {
  const t = useTranslations()
  const reconciliationRetryAt = pendingAttempt?.reconciliationRetryAt ?? null
  const manual = pendingAttempt?.automaticRetries === MAX_AUTOMATIC_REFUND_RETRIES
  const remaining = useCountdown(manual ? reconciliationRetryAt : null)
  const waiting = reconciliationRetryAt !== null && remaining !== 0
  return (
    <Button
      type='submit'
      variant={cancel ? 'destructive' : 'default'}
      className='self-start'
      disabled={disabled || waiting}
      data-pw='membership-refund-submit-button'
    >
      {waiting
        ? t('extracted.admin.membershipRefundForm.reconcilingRefund_4a9345c2')
        : reconciliationRetryAt !== null
          ? t('extracted.admin.membershipRefundForm.refundRecheck')
          : cancel
            ? t('extracted.admin.membershipRefundForm.refundRevokeAccess_4c8a2f19')
            : t('extracted.admin.membershipRefundForm.issueRefund_e91b3d55')}
    </Button>
  )
}
