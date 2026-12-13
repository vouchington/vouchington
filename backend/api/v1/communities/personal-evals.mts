import { currentUserCanManageCommunityAiAgents } from '@services/moderation'
import type { PrivateUser } from '@services/users/types'
import type { Context } from '@jongleberry/api-server'
import { moderatorEvalsEnabled } from '@services/classifiers/moderator-evals-config'
import { loadCommunityWithViewer } from '@services/communities'
import {
  createPersonalSuite,
  personalOptions,
  startPersonalRun,
  storeCredential,
} from '@services/eval-runner/personal'
import { removePersonalKey, type PersonalProvider } from '@services/evals/provider-keys'
import { authorizeEvalScope } from '@services/evals/authorization'
import { assertNotSuspended } from '@services/users'
import app from '../../app.mts'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'

async function scope(ctx: Context, user: PrivateUser, writeKey = false) {
  ctx.assert(moderatorEvalsEnabled(), 404, 'Not found')
  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const { community, membership } = await loadCommunityWithViewer(idOrSlug, user.id)
  ctx.assert(currentUserCanManageCommunityAiAgents(user, community, membership), 403, 'Forbidden')
  if (writeKey) await authorizeEvalScope(user.id, community.id)
  ctx.set('Cache-Control', 'private, no-store')
  return community.id
}

app
  .route('/api/v1/communities/:idOrSlug/personal-evals')
  .get(async (ctx: Context) => {
    const user = await requireAuth(ctx, 'GET:/api/v1/communities/:idOrSlug/personal-evals')
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/personal-evals', {
      path: ctx.params,
      query: ctx.query,
    })
    ctx.json(
      await personalOptions(
        user.id,
        await scope(ctx, user),
        ctx.query.before as string | undefined,
      ),
    )
  })
  .put(async (ctx: Context) => {
    const user = await requireAuth(ctx, 'PUT:/api/v1/communities/:idOrSlug/personal-evals')
    assertNotSuspended(user)
    await scope(ctx, user, true)
    const body = await parseJsonBody<{ provider: PersonalProvider; api_key: string }>(ctx)
    validateRequestContract(ctx, 'PUT:/api/v1/communities/:idOrSlug/personal-evals', {
      path: ctx.params,
      body,
    })
    ctx.json(await storeCredential(user.id, body.provider, body.api_key))
  })
  .post(async (ctx: Context) => {
    const user = await requireAuth(ctx, 'POST:/api/v1/communities/:idOrSlug/personal-evals')
    assertNotSuspended(user)
    const community = await scope(ctx, user)
    const body = await parseJsonBody<{ set_id: string; key_id: string }>(ctx)
    validateRequestContract(ctx, 'POST:/api/v1/communities/:idOrSlug/personal-evals', {
      path: ctx.params,
      body,
    })
    ctx.json({ id: await startPersonalRun(user.id, community, body.set_id, body.key_id) })
  })

app.route('/api/v1/communities/:idOrSlug/personal-evals/:keyId').delete(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'DELETE:/api/v1/communities/:idOrSlug/personal-evals/:keyId')
  ctx.assert(moderatorEvalsEnabled(), 404, 'Not found')
  validateRequestContract(ctx, 'DELETE:/api/v1/communities/:idOrSlug/personal-evals/:keyId', {
    path: ctx.params,
  })
  await removePersonalKey(user.id, (ctx.params as { keyId: string }).keyId)
  ctx.json({ removed: true })
})

app.route('/api/v1/communities/:idOrSlug/personal-evals/suites').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/communities/:idOrSlug/personal-evals/suites')
  assertNotSuspended(user)
  const community = await scope(ctx, user)
  const body = await parseJsonBody<{ text: string; rule: string; matches: boolean }>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/communities/:idOrSlug/personal-evals/suites', {
    path: ctx.params,
    body,
  })
  ctx.json(await createPersonalSuite(user.id, community, body))
})
