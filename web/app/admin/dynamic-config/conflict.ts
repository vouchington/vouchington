import { ApiError } from '@vouchington/api-client'
import type { DynamicConfigFieldValue } from '@/lib/api/client/dynamic-config'

export function savedWithoutHistory(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 500 &&
    err.code === 'DYNAMIC_CONFIG_SAVED_WITHOUT_HISTORY'
  )
}

export function readConflict(error: unknown, field: string) {
  if (
    !(error instanceof ApiError) ||
    error.status !== 409 ||
    error.code !== 'DYNAMIC_CONFIG_CONFLICT'
  )
    return
  const data = error.data
  if (!data || typeof data !== 'object' || !('current' in data)) return
  const current = data.current
  if (!current || typeof current !== 'object') return
  const values = new Map<string, DynamicConfigFieldValue>()
  for (const [name, value] of Object.entries(current)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
      values.set(name, value)
  }
  const value = values.get(field)
  if (value === undefined) return
  values.delete(field)
  const related = Array.from(values, ([name, stored]) => `${name}: ${JSON.stringify(stored)}`)
  return { value, description: [JSON.stringify(value), ...related].join(', ') }
}
