import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  getPublicUserByAny,
  isAdminUser,
  searchAdminUsers,
  searchUsers,
  usersSearchCursorScope,
} from '@services/users'
import { getBookmarksForEntityGroups } from '@services/bookmarks/get'
import { validateUsername } from '@modules/utils'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../response-helpers.mts'
import { apiResponse } from '@vouchington/utils/api-response-contract'
import { apiQuery } from '../../api-query-contract.mts'
import { parseAndValidatePaginatedRequest } from '../../validate-paginated-query.mts'
import { defineQueryContract, queryString } from '@vouchington/pagination'
import { buildPageInfo, createPaginationParser, decodeScopedAliasCursor } from '@modules/pagination'

const usersSearchParser = createPaginationParser({
  cursor: { type: 'simple' },
  limit: { min: 1, max: 25, default: 10 },
})
const usersQuery = defineQueryContract({ username: queryString(), q: queryString() })

app.route('/api/v1/users').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/users', usersSearchParser, usersQuery)
  const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/users')
  const { username, q } = ctx.query

  if (q !== undefined && !username) {
    ctx.assert(currentUser, 401, 'Unauthorized')
    // Repeated q stays the first value. The shared query schema requires that value, so the
    // pagination check has to see the normalized string rather than the raw list.
    if (Array.isArray(ctx.query.q)) ctx.query.q = ctx.query.q[0] ?? ''
    const qValue = ctx.query.q
    const options = parseAndValidatePaginatedRequest(ctx, 'GET:/api/v1/users', usersSearchParser, {
      extraQueryContracts: [usersQuery.queryContract],
    })
    validateRequestContract(ctx, 'GET:/api/v1/users', { query: { q: qValue } })
    const { results: users, page_info } = isAdminUser(currentUser)
      ? await searchAdminUserPage(qValue, options)
      : await searchUsers(qValue, options)

    const muteBookmarks =
      users.length > 0
        ? await getBookmarksForEntityGroups(currentUser, [
            { entityTypeName: 'user', entities: users },
          ])
        : null
    const muted: Record<string, boolean> | undefined = muteBookmarks
      ? Object.fromEntries(users.map(u => [u.id, muteBookmarks[u.id]?.mute ?? false]))
      : undefined

    ctx.json(
      apiResponse('GET:/api/v1/users#search', {
        results: users,
        page_info,
        ...(muted ? { muted } : {}),
      }),
    )
    return
  }

  if (!username || typeof username !== 'string') {
    ctx.throw(422, 'Username or search query is required')
  }
  validateRequestContract(ctx, 'GET:/api/v1/users', { query: { username: ctx.query.username } })

  // Validate and normalize username to prevent enumeration by email/phone
  const validatedUsername = validateUsername(username)

  // Check if searching for self to return private view
  const isSelf = currentUser?.username?.toLowerCase() === validatedUsername.toLowerCase()
  const user = isSelf ? currentUser : await getPublicUserByAny(validatedUsername)

  ctx.assert(user, 404, 'User not found')

  // Only cache for logged-out users
  setAnonymousPublicCacheHeaders(ctx, currentUser)

  ctx.json({ user })
})

async function searchAdminUserPage(query: string, options: { limit: number; after?: string }) {
  const scope = usersSearchCursorScope({ query, admin: true })
  const after = options.after
    ? decodeScopedAliasCursor(options.after, scope, 'Invalid cursor format').alias
    : undefined
  const { results, hasNextPage } = await searchAdminUsers(query, { limit: options.limit, after })
  return {
    results,
    page_info: buildPageInfo(results, {
      hasNextPage,
      getCursor: user => ({ alias: user.username?.toLowerCase() ?? '', scope }),
    }),
  }
}
