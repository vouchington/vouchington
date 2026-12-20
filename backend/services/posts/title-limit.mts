import { createCodedError } from '@vouchington/sentry'
import { POST_TITLE_TOO_LONG } from '@modules/on-error/error-codes'
import {
  postTitleLength,
  POST_TITLE_MAX_LENGTH,
  POST_TITLE_LIMIT_MESSAGE,
} from '@ts-shared/utils/validation-core'

export function assertPostTitleLength(title: unknown) {
  if (typeof title === 'string' && postTitleLength(title) > POST_TITLE_MAX_LENGTH)
    throw createCodedError(422, POST_TITLE_LIMIT_MESSAGE, POST_TITLE_TOO_LONG)
}
