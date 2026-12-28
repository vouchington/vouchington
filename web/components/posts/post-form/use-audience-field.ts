import { useState } from 'react'

// A failed PATCH may already have committed. Remember the author's choice
// even if they switch back to the original value before retrying.
export function useAudienceField<T>(initial: T, stored: T = initial) {
  const [field, setField] = useState({ value: initial, edited: initial !== stored })
  const change = (value: T) => setField({ value, edited: true })
  return [field.value, change, field.edited] as const
}
