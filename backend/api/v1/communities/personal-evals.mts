import { readRevisionPilot } from '@services/evals/revision-pilot'
import { currentUserCanManageCommunityAiAgents } from '@services/moderation'
import type { PrivateUser } from '@services/users/types'
import type { Context } from '@jongleberry/api-server'
import { moderatorEvalsEnabled } from '@services/evals/moderator-evals-config'
import { loadCommunityWithViewer } from '@services/communities'
import {
  createPersonalSuite,
  personalOptions,
  startPersonalRun,
  storeCredential,
} from '@services/eval-runner/personal'
import type { PersonalProvider } from '@services/evals/provider-keys'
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
    const community = await scope(ctx, user)
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/personal-evals', {
      path: ctx.params,
      query: ctx.query,
    })
    const { set_id, pilot_id } = ctx.query
    if (set_id !== undefined || pilot_id !== undefined) {
      ctx.assert(
        typeof set_id === 'string' && typeof pilot_id === 'string',
        400,
        'Provide set_id and pilot_id',
      )
      ctx.json(await readRevisionPilot(user.id, community, set_id, pilot_id))
      return
    }
    ctx.json(await personalOptions(user.id, community, ctx.query.before as string | undefined))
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
    ctx.json({ key: await storeCredential(user.id, body.provider, body.api_key) })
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

app.route('/api/v1/communities/:idOrSlug/personal-evals/suites').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/communities/:idOrSlug/personal-evals/suites')
  assertNotSuspended(user)
  const community = await scope(ctx, user)
  const body = await parseJsonBody<Parameters<typeof createPersonalSuite>[2]>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/communities/:idOrSlug/personal-evals/suites', {
    path: ctx.params,
    body,
  })
  ctx.json(await createPersonalSuite(user.id, community, body))
})
