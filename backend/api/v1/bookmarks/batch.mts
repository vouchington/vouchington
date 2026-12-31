import app from '../../app.mts'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { assertNotSuspended } from '@services/users'
import { upsertBookmarkBatch } from '@services/entity-relation-actions/bookmark-batch'

const operation = 'PUT:/api/v1/bookmarks/batch'

app.route('/api/v1/bookmarks/batch').put(async ctx => {
  const currentUser = await requireAuth(ctx, operation)
  assertNotSuspended(currentUser)
  const body = await parseJsonBody<Parameters<typeof upsertBookmarkBatch>[1]>(ctx, '64kb')
  validateRequestContract(ctx, operation, { body })
  const entityIds = await upsertBookmarkBatch(currentUser, body)
  ctx.json({ entity_ids: entityIds })
})
