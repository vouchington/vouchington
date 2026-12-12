import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  parseJsonBody,
  requireAuthAndRateLimit,
  validateRequestContract,
} from '../../response-helpers.mts'
import { currentUserCanSetVoteWeight } from '@services/vote-weight/authorization'
import { setVoteWeightExternalMultipliers } from '@services/vote-weight/external-multipliers'

type SetExternalMultipliersRequest = {
  multipliers: { user_id: string; multiplier: number | null }[]
}

// PUT /api/v1/vote-weight/external-multipliers
// The external ML pipeline writes its per-user multipliers here, replacing each listed user's
// value (null clears it). No per-user moderator action is recorded: these are automated writes,
// not moderator decisions.
app.route('/api/v1/vote-weight/external-multipliers').put(async (ctx: Context) => {
  await requireAuthAndRateLimit(
    ctx,
    user => currentUserCanSetVoteWeight(user),
    'PUT:/api/v1/vote-weight/external-multipliers',
  )
  const body = (await parseJsonBody(ctx, '256kb')) as SetExternalMultipliersRequest
  validateRequestContract(ctx, 'PUT:/api/v1/vote-weight/external-multipliers', { body })
  await setVoteWeightExternalMultipliers(
    body.multipliers.map(({ user_id, multiplier }) => ({ userId: user_id, multiplier })),
  )
  ctx.setStatus(204)
})
