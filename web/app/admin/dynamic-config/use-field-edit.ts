'use client'

import { useState } from 'react'
import { conflictValue } from './conflict'
import type { DynamicConfigField, DynamicConfigFieldValue } from '@/lib/api/client/dynamic-config'

export type UpdateField = (
  field: string,
  value: DynamicConfigFieldValue,
  expected: DynamicConfigFieldValue,
) => Promise<void>

export function useFieldEdit(field: DynamicConfigField, updateField: UpdateField) {
  const [edit, setEdit] = useState<{ draft: string; expected: DynamicConfigFieldValue }>()
  const [current, setCurrent] = useState<DynamicConfigFieldValue>()
  const baseline = current ?? edit?.expected ?? field.value
  const draft = edit?.draft
  function setDraft(value: string) {
    setEdit({ draft: value, expected: baseline })
  }
  const displayValue = draft ?? String(baseline)
  async function save(value: DynamicConfigFieldValue) {
    try {
      await updateField(field.name, value, baseline)
      setEdit(undefined)
      setCurrent(undefined)
    } catch (err) {
      // Leave the draft in place. A retry compares against the value shown below.
      const stored = conflictValue(err, field.name)
      if (stored !== undefined) setCurrent(stored)
    }
  }

  return {
    baseline,
    current,
    displayValue,
    dirty: draft !== undefined && draft !== String(baseline),
    save,
    setDraft,
  }
}
