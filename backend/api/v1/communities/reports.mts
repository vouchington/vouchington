import './report-modmail.mts'
import { parseRuntimePagination } from '@voucha/api/runtime-pagination'
import { isNativeClientTransportRequest } from '@modules/request-client-info'
import { withNativeProofReason } from '@services/moderation-reports/native-proof-reason'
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
  MODERATION_REPORT_RESOLUTION_STATUSES,
  buildReportPageInfo,
} from '@services/moderation-reports'
import { listCommunityPendingModerationReports } from '@services/moderation-claims'
import { isModerationStaff } from '@services/users'
import { defineQueryContract, queryEnum } from '@vouchington/pagination'
import { createPaginationParser } from '@modules/pagination'
import { parseReportCursor } from '@services/moderation-reports/cursor'
import { apiQuery } from '../../api-query-contract.mts'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import {
  communityModeratorRestrictedActorId,
  communityModeratorVisibleReportSort,
  parseCommunityReportSort,
  redactCommunityBanEvasionContext,
  redactCommunityReport,
} from '@services/moderation-reports/community-helpers'
import { visibleTargetUserId } from '@services/moderation-reports/target-author'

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
  const native = isNativeClientTransportRequest(ctx.req)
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
  // judgements: only site staff see those. An anonymous post's author is visible only to
  // administrators and the author.
  ctx.json({
    reports: reports.map(
      ({
        cursor_created_at: _,
        cursor_report_count: __,
        cursor_severity_rank: ___,
        reporter_user_id,
        reporter_username,
        reporter_display_name,
        reporter_is_deleted,
        note,
        judgement,
        community_ban_evasion,
        automatic_judgement_enabled,
        is_system_generated: _sg,
        target_is_restricted: _tr,
        target_is_anonymous,
        post_moderation_context: _pmc,
        proof_deadline_at: _proofDeadline,
        rejection_reason_visible,
        ...report
      }) => ({
        ...(native ? withNativeProofReason(report) : report),
        author_sees_rejection_reason: !isStaff && rejection_reason_visible,
        ...(isStaff
          ? {
              reporter_user_id,
              reporter_username,
              reporter_display_name,
              reporter_is_deleted,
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
        target_user_id: visibleTargetUserId(
          { target_user_id: report.target_user_id, target_is_anonymous },
          currentUser,
        ),
      }),
    ),
    page_info: buildReportPageInfo(reports, hasNextPage, Boolean(cursor), {
      sort,
      status: 'pending',
      scope: cursorScope,
    }),
  })
})
app.route('/api/v1/communities/:idOrSlug/reports/:reportId').patch(async (ctx: Context) => {
  const currentUser = await requireAuth(
    ctx,
    'PATCH:/api/v1/communities/:idOrSlug/reports/:reportId',
  )
  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const reportId = validateUUIDParam(ctx, 'reportId')
  const isStaff = isModerationStaff(currentUser)
  const community = isStaff
    ? await getCommunityOrThrow(idOrSlug)
    : (await loadCommunityForModerator(currentUser, idOrSlug)).community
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

  const visibleReport = isStaff ? report : redactCommunityReport(report)
  ctx.json({
    report: isNativeClientTransportRequest(ctx.req)
      ? withNativeProofReason(visibleReport)
      : visibleReport,
  })
})
