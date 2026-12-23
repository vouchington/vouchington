import { createCodedError } from '@vouchington/sentry'
import { POST_TITLE_TOO_LONG } from '@modules/on-error/error-codes'
import { codePointLength, POST_TITLE_MAX_LENGTH } from '@ts-shared/utils/validation-core'

export function assertPostTitleLength(title: unknown) {
  if (typeof title === 'string' && codePointLength(title) > POST_TITLE_MAX_LENGTH)
    throw createCodedError(
      422,
      `Title must be ${POST_TITLE_MAX_LENGTH} characters or fewer`,
      POST_TITLE_TOO_LONG,
    )
}
