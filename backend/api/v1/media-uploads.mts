import app from '../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  parseJsonBody,
  validateUUIDParam,
  requireAuth,
  validateRequestContract,
} from '../response-helpers.mts'
import { isFeatureFlagEnabled } from '@services/feature-flags'
import { assertNotSuspended } from '@services/users'
import {
  createMediaUpload,
  completeMediaUpload,
  getMediaUpload,
  deleteMediaUpload,
  type MediaInput,
} from '@services/images/media-uploads'

app.route('/api/v1/media/upload-url').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/media/upload-url')
  ctx.assert(await isFeatureFlagEnabled('privateMediaUploads'), 404, 'Not found')
  assertNotSuspended(user)
  const body = (await parseJsonBody(ctx, '1kb')) as MediaInput
  validateRequestContract(ctx, 'POST:/api/v1/media/upload-url', { body })
  const upload = await createMediaUpload(user.id, body)
  ctx.setStatus(201)
  ctx.json({ upload })
})
app.route('/api/v1/media/:id/completions').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/media/:id/completions')
  ctx.assert(await isFeatureFlagEnabled('privateMediaUploads'), 404, 'Not found')
  assertNotSuspended(user)
  const id = validateUUIDParam(ctx, 'id')
  validateRequestContract(ctx, 'POST:/api/v1/media/:id/completions', { path: ctx.params })
  ctx.json({ upload: await completeMediaUpload(user.id, id) })
})
app.route('/api/v1/media/:id').get(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'GET:/api/v1/media/:id')
  const id = validateUUIDParam(ctx, 'id')
  validateRequestContract(ctx, 'GET:/api/v1/media/:id', { path: ctx.params })
  ctx.json({ upload: await getMediaUpload(user.id, id) })
})
app.route('/api/v1/media/:id').delete(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'DELETE:/api/v1/media/:id')
  const id = validateUUIDParam(ctx, 'id')
  validateRequestContract(ctx, 'DELETE:/api/v1/media/:id', { path: ctx.params })
  await deleteMediaUpload(user.id, id)
  ctx.setStatus(204)
})
