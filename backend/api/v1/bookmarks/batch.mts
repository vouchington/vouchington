import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { assertNotSuspended } from '@services/users'
import { upsertBookmarkBatch } from '@services/entity-relation-actions/bookmark-batch'

const operation = 'PUT:/api/v1/bookmarks/batch'

app.route('/api/v1/bookmarks/batch').put(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, operation)
  assertNotSuspended(currentUser)
  const viewer = ctx.req.headers['x-expected-viewer-id']
  ctx.assert(viewer === undefined || viewer === currentUser.id, 409, 'Viewer changed')
  const body = await parseJsonBody<Parameters<typeof upsertBookmarkBatch>[1]>(ctx, '64kb')
  validateRequestContract(ctx, operation, { body })
  const entityIds = await upsertBookmarkBatch(currentUser, body)
  if (!Array.isArray(entityIds)) {
    ctx.set('X-Bookmark-Batch-Limit', String(entityIds.limit))
    ctx.throw(422, `At most ${entityIds.limit} targets`)
  }
  ctx.json({ entity_ids: entityIds })
})
