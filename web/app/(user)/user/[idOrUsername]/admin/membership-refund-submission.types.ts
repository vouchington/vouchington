import type { MembershipRefundAttempt } from './membership-refund-attempt.ts'
import type { RefundableCharge } from '@/types/api-responses'

import type { MembershipRefundFormState } from './membership-refund-form.types.ts'
export interface RefundSubmissionOptions {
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
}
