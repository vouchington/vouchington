import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { isModerationStaff } from '@services/users'
import { searchPostsForAdminReview } from '@services/post-clearance'
import { createPaginationParser } from '@modules/pagination'
import { requireAuthAndRateLimit } from '../../response-helpers.mts'
import { apiResponse } from '@vouchington/utils/api-response-contract'
import { apiQuery } from '../../api-query-contract.mts'
import { parseAndValidatePaginatedRequest } from '../../validate-paginated-query.mts'

const parser = createPaginationParser({
  cursor: { type: 'simple' },
  limit: { default: 25, max: 100 },
})

/**
 * GET /api/v1/posts/review-queue — Paginated list of posts needing global staff review.
 * Returns posts with derived clearance_status IN ('rejected', 'in_review') and a bounded,
 * provider-neutral moderation summary and media reveal metadata for review context.
 */
app.route('/api/v1/posts/review-queue').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/posts/review-queue', parser)
  const currentUser = await requireAuthAndRateLimit(
    ctx,
    isModerationStaff,
    'GET:/api/v1/posts/review-queue',
  )

  const { limit, after } = parseAndValidatePaginatedRequest(
    ctx,
    'GET:/api/v1/posts/review-queue',
    parser,
  )

  ctx.json(
    apiResponse(
      'GET:/api/v1/posts/review-queue',
      await searchPostsForAdminReview(currentUser, { limit, after }),
    ),
  )
})
