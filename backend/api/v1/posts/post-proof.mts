import { Readable } from 'node:stream'
import type { Context } from '@jongleberry/api-server'
import { isAdminUser, assertNotSuspended } from '@services/users'
import { getPostProofState } from '@services/posts/proof-access'
import { downloadPostProof, removePostProof, uploadPostProof } from '@services/posts/proof-files'
import { placePostProofLegalHold, releasePostProofLegalHold } from '@services/posts/proof-holds'
import { verifyPostProof } from '@services/posts/proof-requests'
import app from '../../app.mts'
import { setPrivateNoStoreCacheHeaders } from '../../cache-headers.mts'
import {
  parseJsonBody,
  requireAuth,
  requireAuthAndRateLimit,
  validateRequestContract,
  validateUUIDParam,
} from '../../response-helpers.mts'

app.route('/api/v1/posts/:postId/proof').get(async (ctx: Context) => {
  setPrivateNoStoreCacheHeaders(ctx)
  const user = await requireAuth(ctx, 'GET:/api/v1/posts/:postId/proof')
  const postId = validateUUIDParam(ctx, 'postId')
  validateRequestContract(ctx, 'GET:/api/v1/posts/:postId/proof', { path: ctx.params })
  ctx.json(await getPostProofState(user, postId))
})

app.route('/api/v1/posts/:postId/proof').post(async (ctx: Context) => {
  ctx.assert(ctx.request.is('json'), 415, 'Invalid Content-Type')
  const user = await requireAuth(ctx, 'POST:/api/v1/posts/:postId/proof')
  assertNotSuspended(user)
  const postId = validateUUIDParam(ctx, 'postId').toLowerCase()
  const body = await parseJsonBody<{ contentBase64: unknown }>(ctx, '1400kb')
  validateRequestContract(ctx, 'POST:/api/v1/posts/:postId/proof', { path: ctx.params, body })
  await uploadPostProof(user, postId, body.contentBase64)
  ctx.setStatus(204)
})

app.route('/api/v1/posts/:postId/proof').delete(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'DELETE:/api/v1/posts/:postId/proof')
  assertNotSuspended(user)
  const postId = validateUUIDParam(ctx, 'postId')
  validateRequestContract(ctx, 'DELETE:/api/v1/posts/:postId/proof', { path: ctx.params })
  await removePostProof(user, postId)
  ctx.setStatus(204)
})

app.route('/api/v1/posts/:postId/proof/file').get(async (ctx: Context) => {
  setPrivateNoStoreCacheHeaders(ctx)
  const user = await requireAuthAndRateLimit(
    ctx,
    isAdminUser,
    'GET:/api/v1/posts/:postId/proof/file',
  )
  assertNotSuspended(user)
  const postId = validateUUIDParam(ctx, 'postId').toLowerCase()
  validateRequestContract(ctx, 'GET:/api/v1/posts/:postId/proof/file', { path: ctx.params })
  const { file, proofId, extension } = await downloadPostProof(user, postId)
  ctx.set('Content-Type', 'application/octet-stream')
  ctx.set('Content-Disposition', `attachment; filename="proof.${extension ?? 'bin'}"`)
  ctx.set('X-Content-Type-Options', 'nosniff')
  ctx.set('X-Proof-Id', proofId)
  await ctx.pipeline(Readable.from([file]))
})

app.route('/api/v1/posts/:postId/proof/verify').post(async (ctx: Context) => {
  ctx.assert(ctx.request.is('json'), 415, 'Invalid Content-Type')
  const user = await requireAuthAndRateLimit(
    ctx,
    isAdminUser,
    'POST:/api/v1/posts/:postId/proof/verify',
  )
  assertNotSuspended(user)
  const postId = validateUUIDParam(ctx, 'postId')
  const body = await parseJsonBody<{ proofId: string }>(ctx, '1kb')
  validateRequestContract(ctx, 'POST:/api/v1/posts/:postId/proof/verify', {
    path: ctx.params,
    body,
  })
  await verifyPostProof(user, postId, body.proofId)
  ctx.setStatus(204)
})

app.route('/api/v1/posts/:postId/proof/hold').post(async (ctx: Context) => {
  ctx.assert(ctx.request.is('json'), 415, 'Invalid Content-Type')
  const user = await requireAuthAndRateLimit(
    ctx,
    isAdminUser,
    'POST:/api/v1/posts/:postId/proof/hold',
  )
  assertNotSuspended(user)
  const postId = validateUUIDParam(ctx, 'postId')
  const body = await parseJsonBody<{ caseReference: string }>(ctx, '2kb')
  validateRequestContract(ctx, 'POST:/api/v1/posts/:postId/proof/hold', { path: ctx.params, body })
  await placePostProofLegalHold(user, postId, body.caseReference)
  ctx.setStatus(204)
})

app.route('/api/v1/posts/:postId/proof/hold').delete(async (ctx: Context) => {
  const user = await requireAuthAndRateLimit(
    ctx,
    isAdminUser,
    'DELETE:/api/v1/posts/:postId/proof/hold',
  )
  assertNotSuspended(user)
  const postId = validateUUIDParam(ctx, 'postId')
  validateRequestContract(ctx, 'DELETE:/api/v1/posts/:postId/proof/hold', { path: ctx.params })
  await releasePostProofLegalHold(user, postId)
  ctx.setStatus(204)
})
