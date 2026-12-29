import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { isModerationStaff } from '@services/users/authorization'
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
    includeActiveBan: !isModerationStaff(currentUser),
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

export async function loadCommunityDetail(
  currentUser: PrivateUser | null,
  idOrSlug: string,
  options?: QueryOptions,
) {
  const loaded = await loadCommunityWithViewer(idOrSlug, currentUser?.id ?? null, options, {
    includePendingApplication: true,
    includeActiveBan: !!currentUser,
    includePublicCommunityBan: !!currentUser,
  })
  const { community, membership, hasPendingApplication, hasActiveBan } = loaded
  if (currentUserCanViewCommunity(currentUser, community, membership, hasActiveBan)) {
    // Staff can read through a ban, but a membership awaiting cleanup must not offer posting.
    return {
      ...loaded,
      membership: hasActiveBan && community.visibility === 'private' ? null : membership,
      applicationOnly: false,
      hasPendingApplication: false,
    }
  }
  assert(currentUser && !hasActiveBan, 404, 'Community not found')
  assert(!community.archived_at || hasPendingApplication, 404, 'Community not found')
  return { ...loaded, applicationOnly: !hasPendingApplication, membership: null }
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
