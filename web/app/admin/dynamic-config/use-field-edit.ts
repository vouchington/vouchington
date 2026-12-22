'use client'

import { useState } from 'react'
import { conflictValue, savedWithoutHistory } from './conflict'
import type { DynamicConfigField, DynamicConfigFieldValue } from '@/lib/api/client/dynamic-config'

export type UpdateField = (
  field: string,
  value: DynamicConfigFieldValue,
  expected: DynamicConfigFieldValue,
) => Promise<void>

export function useFieldEdit(field: DynamicConfigField, updateField: UpdateField) {
  const [draft, setDraft] = useState<string>()
  const [conflict, setConflict] = useState<{
    field: DynamicConfigField
    value: DynamicConfigFieldValue
  }>()
  const [historyMissing, setHistoryMissing] = useState(false)
  // A namespace response replaces field objects even when their values are unchanged.
  // Only the response the edit was submitted against can display its conflict snapshot.
  const current = conflict?.field === field ? conflict.value : undefined
  const baseline = current ?? field.value
  const displayValue = draft ?? String(baseline)

  async function save(value: DynamicConfigFieldValue) {
    try {
      await updateField(field.name, value, baseline)
      setHistoryMissing(false)
    } catch (err) {
      if (!savedWithoutHistory(err)) {
        const stored = conflictValue(err, field.name)
        if (stored !== undefined) setConflict({ field, value: stored })
        return
      }
      setHistoryMissing(true)
    }
    setDraft(undefined)
    setConflict(undefined)
  }

  return {
    baseline,
    current,
    historyMissing,
    showBaseline: draft !== undefined && current === undefined,
    displayValue,
    dirty: draft !== undefined && draft !== String(baseline),
    save,
    setDraft,
  }
}
