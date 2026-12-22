import type { RefObject } from 'react'
import type { MembershipRefundAttempt } from './membership-refund-attempt.ts'
import type { RefundableCharge } from '@/types/api-responses'

export interface MembershipRefundFormState {
  reason: string
  cancel: boolean
  amountStr: string
  note: string
}

export interface MembershipRefundFormProps {
  actorUserId: string
  userId: string
  charges: RefundableCharge[]
  onReload: () => void
}

export interface MembershipRefundSubmissionOptions {
  actorUserId: string
  userId: string
  selectedCharge: RefundableCharge | undefined
  formState: MembershipRefundFormState
  reconciliationRetryAt: number | null
  attemptRef: RefObject<MembershipRefundAttempt | null>
  setPendingAttempt: (value: MembershipRefundAttempt | null) => void
  onInvalidAmount: () => void
  resetForm: () => void
  onReload: () => void
}
