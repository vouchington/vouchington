import { isUUID } from '@modules/utils'
import assert from 'http-assert'
import type { RecentlyViewedEntityType } from './types.mts'
import { upsertRecentlyViewed } from './store.mts'

export const addRecentlyViewed = async (
  sessionId: string,
  userId: string | null,
  entityType: RecentlyViewedEntityType,
  entityId: string | readonly string[],
  requestStartedAt?: number,
) => {
  assert(isUUID(sessionId), 400, 'Invalid session ID')
  assert(!userId || isUUID(userId), 400, 'Invalid user ID')
  const ids = typeof entityId === 'string' ? [entityId] : entityId
  assert(
    ids.every(id => isUUID(id)),
    400,
    'Invalid entity UUID',
  )
  const viewed = entityType === 'user' ? ids.filter(id => id !== userId) : ids
  if (viewed.length)
    await upsertRecentlyViewed(entityType, viewed, sessionId, userId, requestStartedAt)
}
