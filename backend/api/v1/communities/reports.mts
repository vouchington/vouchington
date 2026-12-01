import { parseRuntimePagination } from '@voucha/api/runtime-pagination'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  parseJsonBody,
  requireAuth,
  validateRequestContract,
  validateUUIDParam,
} from '../../response-helpers.mts'
import { loadCommunityForModerator, getCommunityOrThrow } from '@services/communities'
import {
  resolveModerationReport,
  getReporterForCommunityReport,
  MODERATION_REPORT_RESOLUTION_STATUSES,
  buildReportPageInfo,
} from '@services/moderation-reports'
import { listCommunityPendingModerationReports } from '@services/moderation-claims'
import { assertNotSuspended, isModerationStaff } from '@services/users'
import { getPrivateUserByAny } from '@services/users/get'
import { findOrCreateDirectConversation } from '@services/messaging'
import { areUsersBlockedOrMutedEitherWay } from '@services/entity-relations/check-block-mute'
import { defineQueryContract, queryEnum } from '@vouchington/pagination'
import { createPaginationParser } from '@modules/pagination'
import { parseReportCursor } from '@services/moderation-reports/cursor'
import { apiQuery } from '../../api-query-contract.mts'
import { prepareQueryForValidation } from '@services/search-params/prepare-query'
import {
  communityModeratorRestrictedActorId,
  communityModeratorVisibleReportSort,
  parseCommunityReportSort,
  redactCommunityBanEvasionContext,
  redactCommunityReport,
} from '@services/moderation-reports/community-helpers'

const pendingReportsPaginationParser = createPaginationParser({
  cursor: { type: 'simple' },
  limit: { min: 1, max: 100, default: 50 },
})
const pendingReportsFilterQuery = defineQueryContract({
  sort: queryEnum(['severity', 'most_reported', 'created_at_asc', 'created_at_desc'] as const),
})
app.route('/api/v1/communities/:idOrSlug/reports/pending').get(async (ctx: Context) => {
  apiQuery(
    'GET:/api/v1/communities/:idOrSlug/reports/pending',
    pendingReportsPaginationParser,
    pendingReportsFilterQuery,
  )
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/communities/:idOrSlug/reports/pending')
  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const isStaff = isModerationStaff(currentUser)
  // Site staff (admins + moderators) can access any community's reports without membership.
  const community = isStaff
    ? await getCommunityOrThrow(idOrSlug)
    : (await loadCommunityForModerator(currentUser, idOrSlug)).community
  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/reports/pending', {
    path: ctx.params,
  })
  const { limit, after } = parseRuntimePagination(pendingReportsPaginationParser, ctx.query)
  const requestedSort = parseCommunityReportSort(ctx.query.sort)
  const sort = isStaff ? requestedSort : communityModeratorVisibleReportSort(requestedSort)
  const query = prepareQueryForValidation(ctx.query, {
    ...pendingReportsPaginationParser.queryContract,
    ...pendingReportsFilterQuery.queryContract,
  })
  if (ctx.query.limit !== undefined) query.limit = limit
  if (ctx.query.sort !== undefined) query.sort = requestedSort
  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/reports/pending', { query })
  const cursorScope = `community-pending-reports:${community.id}:${isStaff ? 'staff' : 'member'}`
  const cursor = after ? parseReportCursor(after) : null
  ctx.assert(
    !cursor ||
      (!cursor.cluster &&
        cursor.scope === cursorScope &&
        cursor.sort === sort &&
        cursor.status === 'pending'),
    422,
    'Invalid cursor',
  )

  const { reports, hasNextPage } = await listCommunityPendingModerationReports({
    communityId: community.id,
    limit,
    sort,
    excludeAuthorUserId: communityModeratorRestrictedActorId(currentUser),
    afterCursor: cursor?.cluster
      ? null
      : cursor
        ? {
            id: cursor.id,
            reportCount: cursor.reportCount,
            severityRank: cursor.severityRank,
          }
        : null,
  })

  // Community moderators must not see reporter identity, reporter notes, note-derived
  // judgements, or anonymous-post author UUIDs — only site staff can deanonymize.
  ctx.json({
    reports: reports.map(
      ({
        cursor_created_at: _,
        cursor_report_count: __,
        cursor_severity_rank: ___,
        reporter_user_id,
        reporter_username,
        reporter_display_name,
        note,
        judgement,
        community_ban_evasion,
        automatic_judgement_enabled,
        is_system_generated: _sg,
        target_is_restricted: _tr,
        target_is_anonymous,
        post_moderation_context: _pmc,
        ...report
      }) => ({
        ...report,
        ...(isStaff
          ? {
              reporter_user_id,
              reporter_username,
              reporter_display_name,
              note,
              judgement,
              community_ban_evasion,
              automatic_judgement_enabled,
            }
          : {
              judgement: null,
              community_ban_evasion: community_ban_evasion
                ? redactCommunityBanEvasionContext(community_ban_evasion)
                : community_ban_evasion,
            }),
        target_user_id: isStaff || !target_is_anonymous ? report.target_user_id : null,
      }),
    ),
    page_info: buildReportPageInfo(reports, hasNextPage, Boolean(cursor), {
      sort,
      status: 'pending',
      scope: cursorScope,
    }),
  })
})
app.route('/api/v1/communities/:idOrSlug/reports/:reportId/modmail').post(async (ctx: Context) => {
  ctx.assert(ctx.request.is('json'), 415, 'Invalid Content-Type')
  const currentUser = await requireAuth(
    ctx,
    'POST:/api/v1/communities/:idOrSlug/reports/:reportId/modmail',
  )
  assertNotSuspended(currentUser)
  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const reportId = validateUUIDParam(ctx, 'reportId')
  ctx.assert(isModerationStaff(currentUser), 403, 'Forbidden')
  validateRequestContract(ctx, 'POST:/api/v1/communities/:idOrSlug/reports/:reportId/modmail', {
    path: ctx.params,
  })
  const community = await getCommunityOrThrow(idOrSlug)
  const reporterUserId = await getReporterForCommunityReport(reportId, community.id)
  ctx.assert(reporterUserId, 404, 'Report not found in this community')
  ctx.assert(reporterUserId !== currentUser.id, 400, 'Cannot send a message to yourself')
  const reporterUser = await getPrivateUserByAny(reporterUserId)
  ctx.assert(reporterUser, 422, 'Reporter account has been deleted')
  ctx.assert(
    !(await areUsersBlockedOrMutedEitherWay(currentUser.id, reporterUserId)),
    422,
    'Cannot contact reporter: a block or mute exists between you',
  )
  // Create a private DM between the staff member and the reporter so community
  // moderators cannot discover the reporter's identity via the modmail inbox.
  const conversation = await findOrCreateDirectConversation(currentUser.id, reporterUserId)
  ctx.setStatus(201)
  ctx.json({ conversation })
})

app.route('/api/v1/communities/:idOrSlug/reports/:reportId').patch(async (ctx: Context) => {
  const currentUser = await requireAuth(
    ctx,
    'PATCH:/api/v1/communities/:idOrSlug/reports/:reportId',
  )
  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const reportId = validateUUIDParam(ctx, 'reportId')
  const { community } = await loadCommunityForModerator(currentUser, idOrSlug)
  const body = await parseJsonBody<{ status?: unknown }>(ctx)
  validateRequestContract(ctx, 'PATCH:/api/v1/communities/:idOrSlug/reports/:reportId', {
    path: ctx.params,
    body,
  })
  const status = MODERATION_REPORT_RESOLUTION_STATUSES.find(value => value === body.status)
  ctx.assert(status, 422, 'Invalid status')

  const report = await resolveModerationReport(reportId, {
    trainingEvidence: 'staff_or_user',
    communityId: community.id,
    restrictedActorId: communityModeratorRestrictedActorId(currentUser),
    resolvedById: currentUser.id,
    status,
  })

  ctx.json({ report: isModerationStaff(currentUser) ? report : redactCommunityReport(report) })
})
