import { userTag } from '@ts-shared/cache/cache-tags'
import { hasGlobalPrivacyControlHeaders } from '@modules/utils'
import { getUserPublicByIdOrSlugCached } from '@services/entity-fetch'
import type { Context } from '@jongleberry/api-server'
import {
  setAnonymousPublicCacheHeaders,
  setPrivateNoStoreCacheHeaders,
} from '../../cache-headers.mts'
import createHttpError from 'http-errors'
import {
  currentUserCanAccessUser,
  currentUserCanViewUserContent,
  getPrivateUserByIdOrSlug,
  getUserPrivacySettings,
} from '@services/users'

export type AudienceField =
  | 'cards_visibility'
  | 'rewards_program_statuses_visibility'
  | 'spending_categories_visibility'
  | 'follows_visibility'
  | 'topic_follows_visibility'
  | 'rss_feed_follows_visibility'
  | 'community_memberships_visibility'
  | 'followers_visibility'
  | 'likes_visibility'

export async function resolveTargetUser(
  ctx: Context,
  options: {
    privateCollection: boolean
    visibilityField?: AudienceField
  },
): Promise<{
  currentUser: Awaited<ReturnType<Context['getCurrentUser']>>
  target: NonNullable<
    | Awaited<ReturnType<typeof getUserPublicByIdOrSlugCached>>
    | Awaited<ReturnType<typeof getPrivateUserByIdOrSlug>>
  >
  privateCollection: boolean
}> {
  const currentUser = await ctx.getCurrentUser()
  const idOrSlug = ctx.params.idOrSlug!
  const isSelf =
    currentUser?.id.toLowerCase() === idOrSlug.toLowerCase() ||
    (currentUser?.username && idOrSlug.toLowerCase() === currentUser.username.toLowerCase())

  if (options.privateCollection) {
    ctx.assert(currentUser, 401, 'Unauthorized')
  }

  const target =
    isSelf && currentUser
      ? currentUser
      : options.privateCollection
        ? await getPrivateUserByIdOrSlug(idOrSlug)
        : await getUserPublicByIdOrSlugCached(idOrSlug)

  ctx.assert(target, 404, 'User not found')

  if (options.privateCollection) {
    ctx.assert(currentUserCanAccessUser(currentUser, target.id), 403, 'Forbidden')
  }

  if (options.visibilityField && !options.privateCollection && !isSelf) {
    const settings = await getUserPrivacySettings(target.id)
    const audience = settings[options.visibilityField]
    const canView = await currentUserCanViewUserContent(currentUser, target.id, audience)
    ctx.assert(canView, 404, 'User not found')
  }

  return { currentUser, target: target, privateCollection: options.privateCollection }
}

export function applyCacheHeaders(
  ctx: Context,
  isPublicCollection: boolean,
  currentUser: Awaited<ReturnType<Context['getCurrentUser']>>,
  owner: string | { sessionId: string },
) {
  if (isPublicCollection && !currentUser) {
    setAnonymousPublicCacheHeaders(ctx, null)
    if (typeof owner === 'string') ctx.set('Cache-Tag', userTag(owner))
  } else {
    setPrivateNoStoreCacheHeaders(ctx)
  }
}

export function assertSetValue<T extends string>(
  value: string | undefined,
  validValues: Set<T>,
  message: string,
): T {
  if (!value || !validValues.has(value as T)) {
    throw createHttpError(400, message)
  }
  return value as T
}

const VALID_FEED_TYPES = new Set<'article' | 'podcast' | 'video' | 'mixed'>([
  'article',
  'podcast',
  'video',
  'mixed',
])

export function parseFeedType(
  value: unknown,
): 'article' | 'podcast' | 'video' | 'mixed' | undefined {
  if (value === undefined || value === null) return undefined
  if (
    typeof value !== 'string' ||
    !VALID_FEED_TYPES.has(value as 'article' | 'podcast' | 'video' | 'mixed')
  ) {
    throw createHttpError(400, 'Invalid feed_type: must be article, podcast, video, or mixed')
  }
  return value as 'article' | 'podcast' | 'video' | 'mixed'
}

const VALID_MEDIA_TYPES = new Set<'article' | 'audio' | 'video'>(['article', 'audio', 'video'])

export function parseMediaType(value: unknown): 'article' | 'audio' | 'video' | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string' || !VALID_MEDIA_TYPES.has(value as 'article' | 'audio' | 'video')) {
    throw createHttpError(400, 'Invalid media_type: must be article, audio, or video')
  }
  return value as 'article' | 'audio' | 'video'
}

// Only the self alias can select anonymous history. Never accept a session id
// from a path, query parameter or pagination cursor.
export async function resolveCollectionOwner(
  ctx: Context,
  listType: string,
  options: Parameters<typeof resolveTargetUser>[1],
) {
  if (listType === 'viewed') {
    setPrivateNoStoreCacheHeaders(ctx)
    ctx.assert(!hasGlobalPrivacyControlHeaders(ctx.req.headers), 403, 'Forbidden')
    if (ctx.params.idOrSlug === 'me') {
      const currentUser = await ctx.getCurrentUser()
      if (currentUser) return { currentUser, owner: currentUser.id, privateCollection: true }
      const { sid, uid } = await ctx.getSessionTokenData()
      ctx.assert(!uid, 401, 'Unauthorized')
      return { currentUser, owner: { sessionId: sid }, privateCollection: true }
    }
  }
  const { currentUser, target, privateCollection } = await resolveTargetUser(ctx, options)
  return { currentUser, owner: target.id, privateCollection }
}
