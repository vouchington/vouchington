import type { Translator } from '@ts-shared/ui-messages'
import { apiErrorText } from '@/lib/api/display-message'
import { ApiError } from '@vouchington/api-client'

const NAME_SEARCH_TOO_LONG = 'NAME_SEARCH_TOO_LONG'

export function getNameSearchTooLongMessage(error: unknown, t: Translator): string | null {
  if (!(error instanceof ApiError)) return null
  const data = error.data as { code?: unknown; limit?: unknown } | undefined
  const code = error.code ?? (typeof data?.code === 'string' ? data.code : undefined)
  if (code !== NAME_SEARCH_TOO_LONG || typeof data?.limit !== 'number') return null
  return t('shared.searchWordLimit', { max: data.limit })
}

export function getListSearchErrorMessage(error: unknown, t?: Translator): string | null {
  if (t) {
    const wordLimit = getNameSearchTooLongMessage(error, t)
    if (wordLimit) return wordLimit
  }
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
