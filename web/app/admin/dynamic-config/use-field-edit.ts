'use client'

import { useState } from 'react'
import { readConflict, savedNotApplied } from './conflict'
import type { DynamicConfigField, DynamicConfigFieldValue } from '@/lib/api/client/dynamic-config'

export type UpdateField = (
  field: string,
  value: DynamicConfigFieldValue,
  expected: DynamicConfigFieldValue,
) => Promise<void>

export function useFieldEdit(field: DynamicConfigField, updateField: UpdateField) {
  const [draft, setDraft] = useState<string>()
  const [conflict, setConflict] = useState<ReturnType<typeof readConflict>>()
  // A saved value that the servers did not use yet.
  const [unapplied, setUnapplied] = useState<DynamicConfigFieldValue>()
  // Discard warnings already visible at reload, including when the value is unchanged.
  const [previousField, setPreviousField] = useState(field)
  if (previousField !== field) {
    setPreviousField(field)
    setConflict(undefined)
    if (field.value === unapplied) setUnapplied(undefined)
  }
  const current = conflict?.value
  const baseline = current ?? field.value
  const displayValue = draft ?? String(baseline)

  async function save(value: DynamicConfigFieldValue) {
    try {
      await updateField(field.name, value, baseline)
      setUnapplied(undefined)
    } catch (err) {
      if (!savedNotApplied(err)) {
        const stored = readConflict(err, field.name)
        if (stored !== undefined) setConflict(stored)
        return
      }
      setUnapplied(value)
    }
    setDraft(undefined)
    setConflict(undefined)
  }

  return {
    baseline,
    conflict,
    notApplied: unapplied !== undefined,
    showBaseline: draft !== undefined && current === undefined,
    displayValue,
    dirty: draft !== undefined && draft !== String(baseline),
    save,
    setDraft,
  }
}
