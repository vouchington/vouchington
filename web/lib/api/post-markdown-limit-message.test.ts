import { ApiError } from '@vouchington/api-client'
import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { describe, expect, it } from 'vitest'
import { getPostMarkdownLimitDisplayMessages } from './post-markdown-limit-message'

const t = createTranslator('en-US', enMessages)

describe('getPostMarkdownLimitDisplayMessages', () => {
  it('names the limit the server sent', () => {
    const error = new ApiError('long', 422, { code: 'POST_MARKDOWN_TOO_LONG', limit: 5000 })
    expect(getPostMarkdownLimitDisplayMessages(t, error)).toEqual({
      POST_MARKDOWN_TOO_LONG: 'Use 5000 characters or fewer.',
    })
  })

  it.each([
    ['has no limit', new ApiError('long', 422, { code: 'POST_MARKDOWN_TOO_LONG' })],
    ['has another code', new ApiError('long', 422, { code: 'POST_TITLE_TOO_LONG', limit: 255 })],
    ['is not an API error', new Error('offline')],
  ])('leaves the message to the caller when the error %s', (_case, error) => {
    expect(getPostMarkdownLimitDisplayMessages(t, error)).toEqual({})
  })
})
