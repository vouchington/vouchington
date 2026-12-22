import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { PrivateUser } from '@services/users/types'
import { selectCommunityWithOwner } from './select-community.mts'
import { getCommunitiesByAnyMaybeCached } from './get-cached.mts'
import { loadCommunityWithViewer, type LoadedCommunity } from './load-with-viewer.mts'
import {
  currentUserCanModerateCommunity,
  currentUserCanModerateCommunityPublication,
  currentUserCanViewCommunity,
} from './authorization.mts'
import {
  mapCommunityWithOwner,
  type CommunityRowWithOwner,
  type CommunityWithOwner,
} from './get-mapping.mts'

export type { CommunityWithOwner } from './get-mapping.mts'
export type { LoadedCommunity } from './load-with-viewer.mts'

export async function loadCommunityForViewer(
  currentUser: PrivateUser | null,
  idOrSlug: string,
  options?: QueryOptions,
): Promise<LoadedCommunity> {
  const loaded = await loadCommunityWithViewer(idOrSlug, currentUser?.id ?? null, options, {
    includeActiveBan: !currentUser?.roles.includes('administrator'),
  })
  assert(
    currentUserCanViewCommunity(
      currentUser,
      loaded.community,
      loaded.membership,
      loaded.hasActiveBan,
    ),
    404,
    'Community not found',
  )
  return loaded
}

// A preview alone does not authorize community bookmarks.
export async function loadCommunityForViewerOrApplicant(
  currentUser: PrivateUser | null,
  idOrSlug: string,
  options?: QueryOptions,
): Promise<LoadedCommunity> {
  const detail = await loadCommunityDetail(currentUser, idOrSlug, options)
  assert(!detail.applicationOnly, 404, 'Community not found')
  return detail
}

export async function loadCommunityDetail(
  currentUser: PrivateUser | null,
  idOrSlug: string,
  options?: QueryOptions,
) {
  const loaded = await loadCommunityWithViewer(idOrSlug, currentUser?.id ?? null, options, {
    includePendingApplication: true,
    includeActiveBan: !currentUser?.roles.includes('administrator'),
  })
  const { community, membership, hasPendingApplication, hasActiveBan } = loaded
  const canView = currentUserCanViewCommunity(currentUser, community, membership, hasActiveBan)
  if (community.visibility === 'private') {
    assert(currentUser && !hasActiveBan && !community.archived_at, 404, 'Community not found')
    if (!canView && !hasPendingApplication) {
      return { ...loaded, applicationOnly: true }
    }
  }
  const isApplicant = !canView && community.visibility === 'private' && hasPendingApplication
  assert(canView || isApplicant, 404, 'Community not found')
  return {
    ...loaded,
    applicationOnly: false,
    membership: canView ? membership : null,
    hasPendingApplication: isApplicant,
  }
}

export async function loadCommunityForModerator(
  currentUser: PrivateUser,
  idOrSlug: string,
  options?: QueryOptions,
): Promise<LoadedCommunity> {
  const loaded = await loadCommunityWithViewer(idOrSlug, currentUser.id, options)
  assert(
    currentUserCanModerateCommunity(currentUser, loaded.community, loaded.membership),
    403,
    'Forbidden',
  )
  return loaded
}

export async function loadCommunityForPublicationModerator(
  currentUser: PrivateUser,
  idOrSlug: string,
  options?: QueryOptions,
): Promise<LoadedCommunity> {
  const loaded = await loadCommunityWithViewer(idOrSlug, currentUser.id, options)
  assert(
    currentUserCanModerateCommunityPublication(currentUser, loaded.community, loaded.membership),
    403,
    'Forbidden',
  )
  return loaded
}

export async function getCommunityOrThrow(
  idOrSlug: string,
  options?: QueryOptions,
): Promise<CommunityWithOwner> {
  const community = await getCommunity(idOrSlug, options)
  assert(community, 404, 'Community not found')
  return community
}

/** Always queries by slug column — use when the value is a slug, even if it looks like a UUID. */
export async function getCommunityBySlugOnly(slug: string): Promise<CommunityWithOwner | null> {
  const query = selectCommunityWithOwner(sql`/* getCommunityBySlugOnly */ SELECT `).append(
    sql` WHERE c.slug = ${slug.toLowerCase()} AND c.deleted_at IS NULL LIMIT 1`,
  )
  const { rows } = await read(query.text, query.values)
  if (!rows[0]) return null
  return mapCommunityWithOwner(rows[0] as CommunityRowWithOwner)
}

export async function getCommunity(
  idOrSlug: string,
  options?: QueryOptions,
): Promise<CommunityWithOwner | null> {
  const [community] = await getCommunitiesByAnyMaybeCached([idOrSlug], options)
  return community ?? null
}
