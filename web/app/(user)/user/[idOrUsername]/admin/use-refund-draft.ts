import { useState } from 'react'
import type { RefundableCharge } from '@/types/api-responses'
import { chargeKey } from './membership-refund-charge-key.ts'
import { EMPTY_REFUND_FORM } from './membership-refund-form-unsaved.ts'
import type { MembershipRefundFormState } from './membership-refund-form.types.ts'

export function useRefundDraft(
  charges: RefundableCharge[],
  pending: boolean,
  restored?: { selectedChargeKey: string | null; formState: MembershipRefundFormState } | null,
) {
  const chargeSet = charges.map(chargeKey).toSorted().join(',')
  const [previousCharges, setPreviousCharges] = useState(chargeSet)
  const [amountInvalid, setAmountInvalid] = useState(false)
  const [selectedChargeKey, setSelectedChargeKey] = useState(restored?.selectedChargeKey ?? null)
  const [formState, setFormState] = useState(restored?.formState ?? EMPTY_REFUND_FORM)
  function resetForm() {
    setSelectedChargeKey(null)
    setAmountInvalid(false)
    setFormState(EMPTY_REFUND_FORM)
  }
  // Reset only the editable draft. A pending request owns its saved payment across reloads.
  if (chargeSet !== previousCharges) {
    setPreviousCharges(chargeSet)
    if (!pending) resetForm()
  }
  function updateForm(patch: Partial<MembershipRefundFormState>) {
    if (patch.amountStr !== undefined) setAmountInvalid(false)
    setFormState(state => ({ ...state, ...patch }))
  }
  return {
    selectedChargeKey,
    setSelectedChargeKey,
    formState,
    updateForm,
    amountInvalid,
    setAmountInvalid,
    resetForm,
  }
}
