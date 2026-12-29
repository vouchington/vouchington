import { useEffect } from 'react'
import type { MembershipRefundFormState } from './membership-refund-form.types.ts'

export const EMPTY_REFUND_FORM: MembershipRefundFormState = {
  reason: 'goodwill',
  cancel: false,
  amountStr: '',
  note: '',
}

/** An amount or note that is neither blank nor the one saved with an unfinished refund. */
export function useUnsavedRefundText(
  form: MembershipRefundFormState,
  saved: MembershipRefundFormState = EMPTY_REFUND_FORM,
  onDirtyChange?: (dirty: boolean) => void,
) {
  const dirty = (['amountStr', 'note'] as const).some(
    field => form[field] !== '' && form[field] !== saved[field],
  )
  useEffect(() => {
    if (!dirty || !onDirtyChange) return
    onDirtyChange(true)
    return () => onDirtyChange(false)
  }, [dirty, onDirtyChange])
  return dirty
}
