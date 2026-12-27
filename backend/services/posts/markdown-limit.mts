import createHttpError from 'http-errors'
import { POST_MARKDOWN_TOO_LONG } from '@modules/on-error/error-codes'
import { getPostContentLimitsConfig } from '@services/post-content-limits'
import { codePointLength } from '@ts-shared/utils/validation-core'

/**
 * Rejects post text above the configured length. Pass the saved text on an edit: the limit can be
 * lowered, and a client that sends unchanged text back must still be able to edit other fields.
 */
export function assertPostMarkdownLength(markdown: unknown, savedMarkdown?: string) {
  if (typeof markdown !== 'string' || markdown === savedMarkdown) return
  const limit = getPostContentLimitsConfig().post_markdown_max_length
  if (codePointLength(markdown) > limit)
    throw createHttpError(422, `Post text must be ${limit} characters or fewer`, {
      code: POST_MARKDOWN_TOO_LONG,
      limit,
    })
}
