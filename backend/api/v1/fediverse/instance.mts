import { setPrivateNoStoreCacheHeaders } from '../../cache-headers.mts'
import { getCachedElectionGroups } from '@services/elections-votes/shared/cached-groups'
import app from '../../app.mts'
import { attachTopicProvenance } from '@services/content-provenance'
import type { Context } from '@jongleberry/api-server'
import {
  getOptionalAuthAndRateLimit,
  requireAuthAndRateLimit,
  parseJsonBody,
  validateRequestContract,
  validateUUIDParam,
  setAnonymousPublicCacheHeaders,
} from '../../response-helpers.mts'
import { getTopicByAnyCached } from '@services/entity-fetch'
import {
  getPublicFediverseInstanceAttributesCachedBatch,
  getIntegrationStatusAsAdmin,
  setIntegrationStatusAsAdmin,
} from '@services/fediverse-instances'
import { currentUserCanModifyFediverseInstanceIntegrationStatus } from '@services/fediverse-instances/authorization'
import { assertNotSuspended } from '@services/users'

type FediverseIntegrationChangeRequest = {
  integration_status: 'allowed' | 'blocked'
  reason?: string | null
}

app.route('/api/v1/fediverse/instances/:id').get(async (ctx: Context) => {
  const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/fediverse/instances/:id')
  validateRequestContract(ctx, 'GET:/api/v1/fediverse/instances/:id', { path: ctx.params })
  setAnonymousPublicCacheHeaders(ctx, currentUser)
  const topic = await getTopicByAnyCached(ctx.params.id!)
  ctx.assert(
    topic && topic.topic_type === 'fediverse_instance',
    404,
    'Fediverse instance not found',
  )

  const [[labeledTopic], [fediverseInstance], elections] = await Promise.all([
    attachTopicProvenance([topic], currentUser),
    getPublicFediverseInstanceAttributesCachedBatch([topic.id]),
    getCachedElectionGroups({
      topic: [topic.id],
      hostname: topic.hostname?.id ? [topic.hostname.id] : [],
    }),
  ])

  ctx.json({
    topic: labeledTopic,
    fediverse_instance: fediverseInstance ?? null,
    topic_election: elections.topic[0] ?? null,
    hostname_election: elections.hostname[0] ?? null,
  })
})

app.route('/api/v1/admin/fediverse/instances/:id/integration-status').get(async (ctx: Context) => {
  const currentUser = await requireAuthAndRateLimit(
    ctx,
    currentUserCanModifyFediverseInstanceIntegrationStatus,
    'GET:/api/v1/admin/fediverse/instances/:id/integration-status',
  )
  const topicId = validateUUIDParam(ctx, 'id')
  validateRequestContract(ctx, 'GET:/api/v1/admin/fediverse/instances/:id/integration-status', {
    path: ctx.params,
  })
  setPrivateNoStoreCacheHeaders(ctx)
  const integrationStatus = await getIntegrationStatusAsAdmin(currentUser, topicId)
  ctx.json({ topic_id: topicId, integration_status: integrationStatus })
})

app.route('/api/v1/fediverse/instances/:id/integration-changes').post(async (ctx: Context) => {
  const currentUser = await requireAuthAndRateLimit(
    ctx,
    currentUserCanModifyFediverseInstanceIntegrationStatus,
    'POST:/api/v1/fediverse/instances/:id/integration-changes',
  )
  assertNotSuspended(currentUser)
  const topicId = validateUUIDParam(ctx, 'id')

  const topic = await getTopicByAnyCached(topicId)
  ctx.assert(
    topic && topic.topic_type === 'fediverse_instance',
    404,
    'Fediverse instance not found',
  )

  const body = await parseJsonBody<FediverseIntegrationChangeRequest>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/fediverse/instances/:id/integration-changes', {
    body,
    path: ctx.params,
  })

  const status = await setIntegrationStatusAsAdmin(currentUser, {
    topicId,
    integrationStatus: body.integration_status,
    reason: body.reason,
  })

  ctx.json({ status, topic_id: topicId, integration_status: body.integration_status })
})
