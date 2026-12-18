import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { requireAuth } from '../../response-helpers.mts'
import { getNudgeSignals } from '@services/my/nudge-signals'

// GET /api/v1/my/nudge-signals: what the feed's nudge cards need, as booleans.
app.route('/api/v1/my/nudge-signals').get(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/nudge-signals')

  const nudge_signals = await getNudgeSignals(currentUser.id)
  ctx.json({ nudge_signals })
})
