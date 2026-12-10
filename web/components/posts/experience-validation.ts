import { ApiError } from '@vouchington/api-client'

/** Required fields the form checks itself and the API names in its coded 422. */
export type ExperienceFieldKey = 'topic_ids' | 'result' | 'credit_score_range'
export type ExperienceFieldErrors = Partial<Record<ExperienceFieldKey, 'required' | 'invalid'>>

const STRUCTURED_DATA_FIELD_REQUIRED = 'STRUCTURED_DATA_FIELD_REQUIRED'
const STRUCTURED_DATA_INVALID = 'STRUCTURED_DATA_INVALID'
const FIELD_KEYS: ReadonlySet<string> = new Set<ExperienceFieldKey>([
  'topic_ids',
  'result',
  'credit_score_range',
])

/**
 * Maps the API's coded structured data rejection to the form field it names. Returns null for any
 * other error, and an empty map when the named field is not one the form marks inline.
 */
export function getExperienceApiFieldErrors(err: unknown): ExperienceFieldErrors | null {
  if (!(err instanceof ApiError)) return null
  if (err.code !== STRUCTURED_DATA_FIELD_REQUIRED && err.code !== STRUCTURED_DATA_INVALID) {
    return null
  }
  const field = (err.data as { field?: unknown } | null | undefined)?.field
  const key = typeof field === 'string' ? field.split('.')[0]! : ''
  if (!FIELD_KEYS.has(key)) return {}
  return { [key]: err.code === STRUCTURED_DATA_FIELD_REQUIRED ? 'required' : 'invalid' }
}

export function experienceFieldErrorId(field: ExperienceFieldKey): string {
  return `dp-error-${field}`
}

/** aria wiring for a field's control: invalid state plus a pointer to its inline error. */
export function experienceFieldAria(
  errors: ExperienceFieldErrors | undefined,
  field: ExperienceFieldKey,
): { 'aria-invalid'?: 'true'; 'aria-describedby'?: string } {
  if (!errors?.[field]) return {}
  return { 'aria-invalid': 'true', 'aria-describedby': experienceFieldErrorId(field) }
}
