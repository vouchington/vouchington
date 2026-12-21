import type { RefundRequest } from './membership-refund-request.ts'

// invoice_id is always present, so a charge always resolves to a stable non-empty key.
export function chargeKey(
  charge: Pick<RefundRequest, 'charge_id' | 'payment_intent_id' | 'invoice_id'>,
): string {
  return charge.charge_id ?? charge.payment_intent_id ?? charge.invoice_id
}
