import { ApiError } from '@vouchington/api-client'
import type { ExperienceTemplateKey } from '@voucha/types/entities/experience'
import type { StructuredDataState } from './experience-fields-state'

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

function isBlank(value: unknown): boolean {
  return typeof value !== 'string' || value === ''
}

/** Required experience fields that are still empty, before any request is sent. */
export function getExperienceFieldErrors(
  vertical: ExperienceTemplateKey | null,
  structuredData: StructuredDataState,
): ExperienceFieldErrors {
  if (!vertical) return {}
  const errors: ExperienceFieldErrors = {}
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

// Top to bottom, the order the fields render in.
const FIELD_ORDER: readonly ExperienceFieldKey[] = ['credit_score_range', 'topic_ids', 'result']

function fieldElementId(vertical: ExperienceTemplateKey, field: ExperienceFieldKey): string {
  if (field === 'credit_score_range') return 'dp-profile-credit-score'
  const prefix = vertical === 'credit_card' ? 'dp-cc' : 'dp-ba'
  return field === 'topic_ids' ? `${prefix}-topic` : `${prefix}-result`
}

/** Moves focus to the first field the form just marked, so keyboard users land on it. */
export function focusFirstExperienceFieldError(
  vertical: ExperienceTemplateKey | null,
  errors: ExperienceFieldErrors,
): void {
  const field = FIELD_ORDER.find(key => errors[key])
  if (!field || !vertical) return
  document.getElementById(fieldElementId(vertical, field))?.focus()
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
