export interface RefundableCharge {
  charge_id: string | null
  payment_intent_id: string | null
  invoice_id: string
  amount: Money
  amount_refunded: Money
  created_at: string
  description: string | null
}

export interface RefundableChargesResponseBody {
  charges_error_code?: 'REFUND_CHARGES_UNAVAILABLE'
  charges: RefundableCharge[]
  operations: Array<{
    id: string
    requested_at: string
    stopped: boolean
    cancellation_pending: boolean
    amount: Money
  }>
}

interface CompletedMembershipRefundResponseBody {
  outcome: 'completed'
  refund: { id: string }
  cancellation_status: 'not_requested' | 'completed' | 'pending'
}

interface ReconcilingMembershipRefundResponseBody {
  outcome: 'reconciling'
  retry_after_seconds: number
}

export type MembershipRefundResponseBody =
  | CompletedMembershipRefundResponseBody
  | ReconcilingMembershipRefundResponseBody
import type { Money } from '@ts-shared/money'
