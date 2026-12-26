import { read, withPrimaryReads } from '@data-stores/psql'
import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import { isUUID } from '@modules/utils'
import assert from 'http-assert'
import { viewerExtra, type ViewerFlags } from './viewer-columns.mts'
import sql from 'sql-template-strings'
import type { CommunityMember } from './types.mts'
import {
  mapCommunityWithOwner,
  type CommunityRowWithOwner,
  type CommunityWithOwner,
} from './get-mapping.mts'
import { selectCommunityWithOwner } from './select-community.mts'
import { needsLiveRead } from './get-by-any-batch.mts'
import { getCommunityByAnyCachedBatch } from './get-cached.mts'

export type LoadedCommunity = {
  community: CommunityWithOwner
  membership: CommunityMember | null
  hasPendingApplication: boolean
  hasActiveBan: boolean
}

type ViewerRow = CommunityRowWithOwner & {
  membership_id: string | null
  membership_community_id: string
  membership_user_id: string
  membership_role: CommunityMember['role']
  membership_approved_by_id: string | null
  membership_created_at: Date
  membership_updated_at: Date
  membership_removed_at: Date | null
  membership_removed_by_id: string | null
  has_pending_application: boolean | null
  has_active_ban?: boolean
}

async function queryCommunityWithViewer(
  idOrSlug: string,
  viewerId: string | null,
  options: QueryOptions | undefined,
  flags: ViewerFlags,
): Promise<LoadedCommunity | null> {
  if (!needsLiveRead(options)) return queryCachedCommunityWithViewer(idOrSlug, viewerId, flags)
  const extra = viewerExtra(viewerId, flags)
  if (isUUID(idOrSlug)) {
    const statement = sql`/* getCommunityWithViewerById */`
      .append(selectCommunityWithOwner(sql` SELECT `, extra))
      .append(sql` WHERE c.id = ${idOrSlug} AND c.deleted_at IS NULL LIMIT 1`)
    const { rows } = await read(statement, options)
    return mapViewerRow(rows[0] as ViewerRow | undefined)
  }
  const statement = sql`/* getCommunityWithViewerBySlug */`
    .append(selectCommunityWithOwner(sql` SELECT `, extra))
    .append(sql` WHERE c.slug = ${idOrSlug.toLowerCase()} AND c.deleted_at IS NULL LIMIT 1`)
  const { rows } = await read(statement, options)
  return mapViewerRow(rows[0] as ViewerRow | undefined)
}

/** The community comes from the entity cache; viewer state is read live. */
async function queryCachedCommunityWithViewer(
  idOrSlug: string,
  viewerId: string | null,
  flags: ViewerFlags,
): Promise<LoadedCommunity | null> {
  const [loaded] = await queryCachedCommunitiesWithViewer([idOrSlug], viewerId, flags)
  return loaded ?? null
}

export async function queryCachedCommunitiesWithViewer(
  identifiers: string[],
  viewerId: string | null,
  flags: ViewerFlags,
): Promise<(LoadedCommunity | null)[]> {
  const communities = await getCommunityByAnyCachedBatch(identifiers)
  const ids = communities.flatMap(c => (c ? [c.id] : []))
  if (!viewerId || !ids.length)
    return communities.map(
      community =>
        community && {
          community,
          membership: null,
          hasPendingApplication: false,
          hasActiveBan: false,
        },
    )
  // A ban ends access to a private community, so that read must not lag behind the ban.
  const banEndsAccess =
    flags.includeActiveBan && communities.some(c => c && c.visibility !== 'public')
  const includeActiveBan = banEndsAccess || flags.includePublicCommunityBan
  const extra = viewerExtra(viewerId, { ...flags, includeActiveBan })
  const statement = (
    identifiers.every(isUUID)
      ? sql`/* getCommunityViewerStateById */ SELECT c.id`
      : sql`/* getCommunityViewerStateBySlug */ SELECT c.id`
  )
    .append(extra.columns)
    .append(sql` FROM unnest(${ids}::uuid[]) AS c(id)`)
    .append(extra.join)
  const loadViewerState = () => read<ViewerStateRow & { id: string }>(statement)
  const { rows } = await (banEndsAccess ? withPrimaryReads(loadViewerState) : loadViewerState())
  const states = new Map(rows.map(row => [row.id, mapViewerState(row)]))
  return communities.map(
    community =>
      community && {
        community,
        ...states.get(community.id)!,
        hasActiveBan:
          (community.visibility !== 'public' || flags.includePublicCommunityBan === true) &&
          states.get(community.id)!.hasActiveBan,
      },
  )
}

/** Community and viewer membership read on the transaction. Takes no row lock. */
export async function lockCommunityWithViewer(
  query: TransactionQuery,
  communityId: string,
  viewerId: string,
): Promise<LoadedCommunity | null> {
  const statement = sql`/* lockCommunityRestrictionWrites */`
    .append(selectCommunityWithOwner(sql` SELECT `, viewerExtra(viewerId)))
    .append(sql` WHERE c.id = ${communityId} AND c.deleted_at IS NULL`)
  const { rows } = await query(statement)
  return mapViewerRow(rows[0] as ViewerRow | undefined)
}

type ViewerStateRow = Omit<ViewerRow, keyof CommunityRowWithOwner>

function mapViewerState(row: ViewerStateRow): Omit<LoadedCommunity, 'community'> {
  return {
    membership: row.membership_id
      ? ({
          id: row.membership_id,
          community_id: row.membership_community_id,
          user_id: row.membership_user_id,
          role: row.membership_role,
          approved_by_id: row.membership_approved_by_id,
          created_at: row.membership_created_at,
          updated_at: row.membership_updated_at,
          removed_at: row.membership_removed_at,
          removed_by_id: row.membership_removed_by_id,
        } as CommunityMember)
      : null,
    hasPendingApplication: row.has_pending_application === true,
    hasActiveBan: row.has_active_ban === true,
  }
}

function mapViewerRow(row: ViewerRow | undefined): LoadedCommunity | null {
  if (!row) return null
  const {
    membership_id,
    membership_community_id,
    membership_user_id,
    membership_role,
    membership_approved_by_id,
    membership_created_at,
    membership_updated_at,
    membership_removed_at,
    membership_removed_by_id,
    has_pending_application,
    has_active_ban,
    ...communityRow
  } = row
  return { community: mapCommunityWithOwner(communityRow), ...mapViewerState(row) }
}

/** One read for the community and the viewer's membership; null when no live community matches. */
export async function getCommunityWithViewer(
  idOrSlug: string,
  viewerId: string | null,
  options?: QueryOptions,
): Promise<LoadedCommunity | null> {
  return queryCommunityWithViewer(idOrSlug, viewerId, options, {})
}

/** Like `getCommunityWithViewer`, throwing 404 "Community not found" when there is no community. */
export async function loadCommunityWithViewer(
  idOrSlug: string,
  viewerId: string | null,
  options?: QueryOptions,
  flags: ViewerFlags = {},
): Promise<LoadedCommunity> {
  const loaded = await queryCommunityWithViewer(idOrSlug, viewerId, options, flags)
  assert(loaded, 404, 'Community not found')
  return loaded
}
