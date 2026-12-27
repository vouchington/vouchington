import type { Translator } from '@ts-shared/ui-messages'
import { ApiError } from '@vouchington/api-client'

const POST_MARKDOWN_TOO_LONG = 'POST_MARKDOWN_TOO_LONG'

/** Names the limit the server applied. Spread into `displayMessageByCode`. */
export function getPostMarkdownLimitDisplayMessages(
  t: Translator,
  error: unknown,
): Record<string, string> {
  if (!(error instanceof ApiError) || error.code !== POST_MARKDOWN_TOO_LONG) return {}
  const { limit } = (error.data ?? {}) as { limit?: unknown }
  return typeof limit === 'number'
    ? { [POST_MARKDOWN_TOO_LONG]: t('shared.characterLimit', { max: limit }) }
    : {}
}
