import { apiErrorText } from '@/lib/api/display-message'
import { ApiError } from '@vouchington/api-client'

export function getListSearchErrorMessage(error: unknown): string | null {
  if (!(error instanceof ApiError) || (error.status !== 400 && error.status !== 422)) return null
  // ast-grep-ignore: web-english -- never shown: a 400 or 422 response always carries its own message
  return apiErrorText(error, 'Search failed')
}

export interface ListSearchErrorResult {
  error: string
}

export function isListSearchErrorResult(value: unknown): value is ListSearchErrorResult {
  return (
    value != null &&
    typeof value === 'object' &&
    'error' in value &&
    typeof value.error === 'string'
  )
}
