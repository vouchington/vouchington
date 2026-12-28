import app from '../../app.mts'
import { apiQuery } from '../../api-query-contract.mts'
import type { Context } from '@jongleberry/api-server'
import { requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { currentUserCanModerateCommunity, loadCommunityWithViewer } from '@services/communities'
import { isModerationStaff } from '@services/users'
import {
  searchCommunityModerationQueue,
  encodeCommunityModerationQueueCursor,
  type CommunityModerationQueueSource,
} from '@services/communities/publications/moderation-queue'
import { communityModeratorRestrictedActorId } from '@services/moderation-reports/community-helpers'
import { visibleTargetUserId } from '@services/moderation-reports/target-author'
import { communityModerationQueueQuery } from './query-contracts-helpers.mts'

/**
 * GET /api/v1/communities/:idOrSlug/moderation-queue
 *
 * Returns the community moderation queue. Requires authentication and community membership.
 * Site staff receive reporter-only context; community moderators and members receive
 * redacted views without reporter identity, reporter notes, or note-derived judgements.
 */
app.route('/api/v1/communities/:idOrSlug/moderation-queue').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/communities/:idOrSlug/moderation-queue', communityModerationQueueQuery)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/communities/:idOrSlug/moderation-queue')
  const { idOrSlug } = ctx.params as { idOrSlug: string }

  // Resolve community first so membership lookup uses the UUID (not slug)
  const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id)

  // Site staff can access any community queue; regular users must be members
  const isStaff = isModerationStaff(currentUser)
  ctx.assert(isStaff || membership !== null, 403, 'Forbidden')

  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/moderation-queue', {
    path: ctx.params,
  })

  // Site staff and community mods/owners can moderate; only site staff get reporter-only fields.
  const viewerTier: 'moderator' | 'member' =
    isStaff || currentUserCanModerateCommunity(currentUser, community, membership)
      ? 'moderator'
      : 'member'

  const limitRaw = ctx.query.limit !== undefined ? Number(ctx.query.limit) : 25
  const limit =
    Number.isFinite(limitRaw) && limitRaw > 0
      ? Math.min(Math.max(Math.floor(limitRaw), 1), 100)
      : 25

  const after = typeof ctx.query.after === 'string' ? ctx.query.after : undefined
  const source = parseQueueSource(ctx.query.source)
  const query = {
    limit: ctx.query.limit === undefined ? undefined : limit,
    after: ctx.query.after,
    source: ctx.query.source,
  }
  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/moderation-queue', { query })

  const { entries, hasNextPage } = await searchCommunityModerationQueue(community.id, {
    limit,
    after,
    source,
    // Pre-publication reviews leak unpublished post titles; restrict them to moderator tier.
    includeModeratorSources: viewerTier === 'moderator',
    viewerTier,
    excludeReportAuthorUserId: communityModeratorRestrictedActorId(currentUser),
  })

  const responseEntries =
    viewerTier === 'member'
      ? entries.map(
          ({
            reporter_user_id: _r,
            reporter_username: _u,
            reporter_display_name: _dn,
            reporter_is_deleted: _ridel,
            note: _n,
            resolved_by_id: _rid,
            resolver_username: _ru,
            resolver_display_name: _rd,
            resolver_is_deleted: _rdel,
            cursor_created_at: _c,
            cursor_report_count: _crc,
            cursor_severity_rank: _csr,
            admin_action_path: _a,
            target_is_restricted,
            target_is_anonymous: _ta,
            rejection_reason_visible: _visible,
            target_label,
            target_content,
            target_path,
            judgement: _j,
            automatic_judgement_enabled: _aje,
            post_moderation_context,
            ...entry
          }) => {
            // Hidden = private/followers-only OR soft-deleted: also drop the moderation
            // context. The AI judgement is staff-only because it can derive from reporter notes.
            const hidden = target_is_restricted || entry.target_available === false
            return {
              ...entry,
              author_sees_rejection_reason: false,
              target_label: target_is_restricted ? '[Private content]' : target_label,
              target_content: hidden ? null : target_content,
              target_path: target_is_restricted ? null : target_path,
              // Members never need to identify the target user (no Warn action for members).
              target_user_id: null,
              judgement: null,
              post_moderation_context: hidden ? null : post_moderation_context,
            }
          },
        )
      : entries.map(
          ({
            cursor_created_at: _,
            target_is_restricted: _t,
            target_is_anonymous,
            rejection_reason_visible,
            ...entry
          }) => {
            const { cursor_report_count: _crc, cursor_severity_rank: _csr, ...publicEntry } = entry
            // Community moderators/owners review reports without reporter identity or reporter
            // notes (matching /communities/:idOrSlug/reports/pending). Only site staff see
            // reporter-only context. An anonymous post's author is visible only to
            // administrators and the author.
            const target_user_id = visibleTargetUserId(
              { target_user_id: publicEntry.target_user_id, target_is_anonymous },
              currentUser,
            )
            if (!isStaff) {
              const {
                reporter_user_id: _rid,
                reporter_username: _run,
                reporter_display_name: _rdn,
                reporter_is_deleted: _rdel,
                note: _note,
                judgement: _judgement,
                automatic_judgement_enabled: _aje,
                ...rest
              } = publicEntry
              return {
                ...rest,
                target_user_id,
                judgement: null,
                author_sees_rejection_reason: rejection_reason_visible,
              }
            }
            return { ...publicEntry, target_user_id, author_sees_rejection_reason: false }
          },
        )

  ctx.json({
    entries: responseEntries,
    page_info: {
      has_next_page: hasNextPage,
      end_cursor:
        hasNextPage && entries.length > 0
          ? encodeCommunityModerationQueueCursor(entries.at(-1)!)
          : null,
      start_cursor: null,
    },
    viewer_tier: viewerTier,
  })
})

function parseQueueSource(value: unknown): CommunityModerationQueueSource | undefined {
  return value === 'report' || value === 'community_review' ? value : undefined
}
