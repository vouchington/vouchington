'use client'

import { useState } from 'react'
import { readConflict, savedWithoutHistory } from './conflict'
import type { DynamicConfigField, DynamicConfigFieldValue } from '@/lib/api/client/dynamic-config'

export type UpdateField = (
  field: string,
  value: DynamicConfigFieldValue,
  expected: DynamicConfigFieldValue,
) => Promise<void>

export function useFieldEdit(field: DynamicConfigField, updateField: UpdateField) {
  const [draft, setDraft] = useState<string>()
  const [conflict, setConflict] = useState<ReturnType<typeof readConflict>>()
  const [historyMissing, setHistoryMissing] = useState(false)
  // Discard warnings already visible at reload, including when the value is unchanged.
  const [previousField, setPreviousField] = useState(field)
  if (previousField !== field) {
    setPreviousField(field)
    setConflict(undefined)
  }
  const current = conflict?.value
  const baseline = current ?? field.value
  const displayValue = draft ?? String(baseline)

  async function save(value: DynamicConfigFieldValue) {
    try {
      await updateField(field.name, value, baseline)
      setHistoryMissing(false)
    } catch (err) {
      if (!savedWithoutHistory(err)) {
        const stored = readConflict(err, field.name)
        if (stored !== undefined) setConflict(stored)
        return
      }
      setHistoryMissing(true)
    }
    setDraft(undefined)
    setConflict(undefined)
  }

  return {
    baseline,
    conflict,
    historyMissing,
    showBaseline: draft !== undefined && current === undefined,
    displayValue,
    dirty: draft !== undefined && draft !== String(baseline),
    save,
    setDraft,
  }
}
