import createHttpError from 'http-errors'
import { NAME_SEARCH_TOO_LONG } from '@modules/on-error/error-codes'
import { splitNameSearchWords } from '@modules/search-utils/name'
import { getNameWordLimit } from './config.mts'

export function isNameSearchTooLong(query: unknown, limit = getNameWordLimit()): boolean {
  return typeof query === 'string' && splitNameSearchWords(query).length > limit
}

export function assertNameSearchWordLimit(query: unknown, limit = getNameWordLimit()): void {
  if (isNameSearchTooLong(query, limit)) {
    throw createHttpError(422, `Search query must be ${limit} words or fewer`, {
      code: NAME_SEARCH_TOO_LONG,
      limit,
    })
  }
}
