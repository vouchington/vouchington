export const paginationSource = `export function response(rows, limit, options) {
  const hasNextPage = rows.length === limit
  const hasNext = options.pageSize <= rows.length
  const page = { has_next_page: rows.length === 100 }
  const helper = { hasNextPage: getEffectiveLimit(options) === rows.length }
  return { hasNextPage, hasNext, page, helper }
}
`
export const continuationSource = `export function batch(rows, limit) {
  const hasMore = rows.length === limit
  return { hasMore, hasNextPage: rows.length > limit, hasNext: rows.length === limit + 1 }
}
`

const serviceSource = `export function list(rows, options) {
  let hasMore = rows.length == options.pagination.limit
  hasMore = rows.length === 100
  return { hasMore, hasNext: rows.length > options.pagination.limit }
}
`

export const pagination = 'pagination-no-exact-limit-has-next'
export const paginationProbes: Array<[string, string, string[]]> = [
  ['backend/services/example/search.mts', serviceSource, [pagination, pagination]],
  ['backend/services/topics/merge-preflight-pages.mts', continuationSource, []],
  [
    'backend/services/topics/merge-effects-pages.mts',
    paginationSource,
    Array<string>(4).fill(pagination),
  ],
]
