import { describe, expect, it } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import type { Translator } from '@ts-shared/ui-messages'
import { getListSearchErrorMessage, getNameSearchTooLongMessage } from './list-search-error'

const mockT = ((key: string, values?: Record<string, unknown>) =>
  key === 'shared.searchWordLimit'
    ? `Use ${String(values?.max)} words or fewer.`
    : key) as Translator

describe('getListSearchErrorMessage', () => {
  it('returns backend messages for recoverable 400 and 422 search errors', () => {
    expect(
      getListSearchErrorMessage(new ApiError('Bad Request', 400, { error: 'Topic not found' })),
    ).toBe('Topic not found')
    expect(
      getListSearchErrorMessage(
        new ApiError('Unprocessable Entity', 422, { error: 'Too many topics' }),
      ),
    ).toBe('Too many topics')
  })

  it('translates NAME_SEARCH_TOO_LONG with its limit', () => {
    const error = new ApiError('Search query must be 16 words or fewer', 422, {
      code: 'NAME_SEARCH_TOO_LONG',
      limit: 16,
    })
    expect(getNameSearchTooLongMessage(error, mockT)).toBe('Use 16 words or fewer.')
    expect(getListSearchErrorMessage(error, mockT)).toBe('Use 16 words or fewer.')
  })

  it('ignores non-search ApiError statuses', () => {
    expect(getListSearchErrorMessage(new ApiError('Forbidden', 403))).toBeNull()
    expect(getListSearchErrorMessage(new ApiError('Server error', 500))).toBeNull()
  })
})
