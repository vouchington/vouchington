import { ApiError } from '@vouchington/api-client'
import type { Translator } from '@ts-shared/ui-messages'
import onError from '@/lib/on-error'

/** Leave the editor open so the person can copy the draft before reloading. */
export function reportMissingEntry(error: unknown, t: Translator): boolean {
  if (!(error instanceof ApiError && error.status === 404)) return false
  onError(error, { fallback: t('settings.entryUnavailable'), useServerMessage: false })
  return true
}
