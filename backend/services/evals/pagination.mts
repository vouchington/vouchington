import assert from 'http-assert'
import { getEvalConfig } from './config.mts'

export function evalPageSize(limit?: number) {
  const { pageSize, maxPageSize } = getEvalConfig()
  const size = limit ?? pageSize
  assert(Number.isInteger(size) && size > 0, 400, 'Invalid page size')
  return Math.min(size, maxPageSize)
}

export function evalPage<T extends { id: string }>(rows: T[], limit: number) {
  const results = rows.slice(0, limit)
  const has_next_page = rows.length > limit
  return { results, has_next_page, next_cursor: has_next_page ? results[limit - 1]!.id : null }
}
