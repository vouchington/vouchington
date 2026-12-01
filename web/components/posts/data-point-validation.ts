import { ApiError } from '@vouchington/api-client'
import type { DataPointVertical } from '@voucha/types/entities/data-point'
import type { StructuredDataState } from './data-point-fields-state'

/** Required fields the form checks itself and the API names in its coded 422. */
export type DataPointFieldKey = 'topic_ids' | 'result' | 'credit_score_range'
export type DataPointFieldErrors = Partial<Record<DataPointFieldKey, 'required' | 'invalid'>>

const STRUCTURED_DATA_FIELD_REQUIRED = 'STRUCTURED_DATA_FIELD_REQUIRED'
const STRUCTURED_DATA_INVALID = 'STRUCTURED_DATA_INVALID'
const FIELD_KEYS: ReadonlySet<string> = new Set<DataPointFieldKey>([
  'topic_ids',
  'result',
  'credit_score_range',
])

function isBlank(value: unknown): boolean {
  return typeof value !== 'string' || value === ''
}

/** Required data point fields that are still empty, before any request is sent. */
export function getDataPointFieldErrors(
  vertical: DataPointVertical | null,
  structuredData: StructuredDataState,
): DataPointFieldErrors {
  if (!vertical) return {}
  const errors: DataPointFieldErrors = {}
  const { topic_ids: topicIds } = structuredData
  if (!Array.isArray(topicIds) || topicIds.length === 0 || isBlank(topicIds[0])) {
    errors.topic_ids = 'required'
  }
  if (isBlank(structuredData.result)) errors.result = 'required'
  if (vertical === 'credit_card' && isBlank(structuredData.credit_score_range)) {
    errors.credit_score_range = 'required'
  }
  return errors
}

/**
 * Maps the API's coded structured data rejection to the form field it names. Returns null for any
 * other error, and an empty map when the named field is not one the form marks inline.
 */
export function getDataPointApiFieldErrors(err: unknown): DataPointFieldErrors | null {
  if (!(err instanceof ApiError)) return null
  if (err.code !== STRUCTURED_DATA_FIELD_REQUIRED && err.code !== STRUCTURED_DATA_INVALID) {
    return null
  }
  const field = (err.data as { field?: unknown } | null | undefined)?.field
  const key = typeof field === 'string' ? field.split('.')[0]! : ''
  if (!FIELD_KEYS.has(key)) return {}
  return { [key]: err.code === STRUCTURED_DATA_FIELD_REQUIRED ? 'required' : 'invalid' }
}

// Top to bottom, the order the fields render in.
const FIELD_ORDER: readonly DataPointFieldKey[] = ['credit_score_range', 'topic_ids', 'result']

function fieldElementId(vertical: DataPointVertical, field: DataPointFieldKey): string {
  if (field === 'credit_score_range') return 'dp-profile-credit-score'
  const prefix = vertical === 'credit_card' ? 'dp-cc' : 'dp-ba'
  return field === 'topic_ids' ? `${prefix}-topic` : `${prefix}-result`
}

/** Moves focus to the first field the form just marked, so keyboard users land on it. */
export function focusFirstDataPointFieldError(
  vertical: DataPointVertical | null,
  errors: DataPointFieldErrors,
): void {
  const field = FIELD_ORDER.find(key => errors[key])
  if (!field || !vertical) return
  document.getElementById(fieldElementId(vertical, field))?.focus()
}

export function dataPointFieldErrorId(field: DataPointFieldKey): string {
  return `dp-error-${field}`
}

/** aria wiring for a field's control: invalid state plus a pointer to its inline error. */
export function dataPointFieldAria(
  errors: DataPointFieldErrors | undefined,
  field: DataPointFieldKey,
): { 'aria-invalid'?: 'true'; 'aria-describedby'?: string } {
  if (!errors?.[field]) return {}
  return { 'aria-invalid': 'true', 'aria-describedby': dataPointFieldErrorId(field) }
}
