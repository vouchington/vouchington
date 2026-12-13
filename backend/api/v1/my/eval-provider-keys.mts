import type { Context } from '@jongleberry/api-server'
import { listPersonalKeys, removePersonalKey } from '@services/evals/provider-keys'
import app from '../../app.mts'
import {
  requireAuth,
  requireAuthForSuspendedException,
  validateRequestContract,
} from '../../response-helpers.mts'

// Revocation belongs to the owner, including after moderator access or rollout ends.
app.route('/api/v1/my/eval-provider-keys').get(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/eval-provider-keys')
  validateRequestContract(ctx, 'GET:/api/v1/my/eval-provider-keys', { query: ctx.query })
  ctx.set('Cache-Control', 'private, no-store')
  ctx.json({ results: await listPersonalKeys(currentUser.id) })
})
app.route('/api/v1/my/eval-provider-keys/:keyId').delete(async (ctx: Context) => {
  const currentUser = await requireAuthForSuspendedException(
    ctx,
    'DELETE:/api/v1/my/eval-provider-keys/:keyId',
  )
  validateRequestContract(ctx, 'DELETE:/api/v1/my/eval-provider-keys/:keyId', { path: ctx.params })
  await removePersonalKey(currentUser.id, (ctx.params as { keyId: string }).keyId)
  ctx.json({ removed: true })
})
