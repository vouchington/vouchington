import { ApiError } from '@vouchington/api-client'
import type { DynamicConfigFieldValue } from '@/lib/api/client/dynamic-config'

export function savedWithoutHistory(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 500 &&
    err.code === 'DYNAMIC_CONFIG_SAVED_WITHOUT_HISTORY'
  )
}

export function conflictValue(error: unknown, field: string): DynamicConfigFieldValue | undefined {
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
  const value: unknown = Reflect.get(current, field)
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
    return value
  return undefined
}
