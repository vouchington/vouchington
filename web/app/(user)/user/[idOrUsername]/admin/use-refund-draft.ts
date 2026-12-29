import { useCallback, useState } from 'react'
import type { RefundableCharge } from '@/types/api-responses'
import type { MembershipRefundAttempt } from './membership-refund-attempt.ts'
import { matchesRefundRequest } from './membership-refund-attempt-validation.ts'
import type { RefundRequest } from './membership-refund-request.ts'
import { chargeKey } from './membership-refund-charge-key.ts'
import { EMPTY_REFUND_FORM } from './membership-refund-form-unsaved.ts'
import type { MembershipRefundFormState } from './membership-refund-form.types.ts'

export function useRefundDraft(
  charges: RefundableCharge[],
  reloading: boolean,
  restored?: { attempt: MembershipRefundAttempt; formState: MembershipRefundFormState } | null,
) {
  const chargeSet = charges.map(chargeKey).toSorted().join(',')
  const [previousCharges, setPreviousCharges] = useState(chargeSet)
  const [amountInvalid, setAmountInvalid] = useState(false)
  const [pendingAttempt, setPendingAttempt] = useState(restored?.attempt ?? null)
  // A submitted draft belongs to the exact payment, even after a definite rejection.
  const [selection, setSelection] = useState<string | RefundRequest | null>(
    restored?.attempt.request ?? null,
  )
  const trackAttempt = useCallback((attempt: MembershipRefundAttempt | null) => {
    setPendingAttempt(attempt)
    if (attempt) setSelection(attempt.request)
  }, [])
  const submitted = selection !== null && typeof selection !== 'string'
  const selectedCharge = submitted
    ? charges.find(charge => matchesRefundRequest(charge, selection))
    : (charges.find(charge => chargeKey(charge) === selection) ?? charges.at(0))
  const [formState, setFormState] = useState(restored?.formState ?? EMPTY_REFUND_FORM)
  function resetForm() {
    setSelection(null)
    setAmountInvalid(false)
    setFormState(EMPTY_REFUND_FORM)
  }
  // Compare with the last editable list. A restored payment can also be missing
  // from the very first list, without any change to the set of charges.
  if (
    !reloading &&
    !pendingAttempt &&
    (chargeSet !== previousCharges || (submitted && !selectedCharge))
  ) {
    setPreviousCharges(chargeSet)
    resetForm()
  }
  function selectCharge(charge: RefundableCharge) {
    if (selectedCharge && chargeKey(charge) === chargeKey(selectedCharge)) return
    if (submitted) resetForm()
    else updateForm({ amountStr: '' })
    setSelection(chargeKey(charge))
  }
  function updateForm(patch: Partial<MembershipRefundFormState>) {
    if (patch.amountStr !== undefined) setAmountInvalid(false)
    setFormState(state => ({ ...state, ...patch }))
  }
  return {
    pendingAttempt,
    setPendingAttempt: trackAttempt,
    selectedCharge,
    selectCharge,
    formState,
    updateForm,
    amountInvalid,
    setAmountInvalid,
    resetForm,
  }
}
