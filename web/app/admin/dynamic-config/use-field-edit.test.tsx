import { act, renderHook } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { describe, expect, it, vi } from 'vitest'
import { useFieldEdit, type UpdateField } from './use-field-edit'

const field = (value: boolean) => ({
  name: 'memberships',
  type: 'boolean' as const,
  value,
  default_value: false,
  description: 'Memberships',
})

describe('a save that is not in effect yet', () => {
  it('stops warning once a later load shows the saved value', async () => {
    const updateField = vi
      .fn<UpdateField>()
      .mockRejectedValue(new ApiError('Saved', 500, { code: 'DYNAMIC_CONFIG_SAVED_NOT_APPLIED' }))
    const { result, rerender } = renderHook(({ value }) => useFieldEdit(value, updateField), {
      initialProps: { value: field(false) },
    })
    await act(() => result.current.save(true))
    expect(result.current.notApplied).toBe(true)

    rerender({ value: field(false) })
    expect(result.current.notApplied).toBe(true)

    rerender({ value: field(true) })
    expect(result.current.notApplied).toBe(false)
  })
})
