import type { Context } from '@jongleberry/api-server'
import { getTopicByAnyCached } from '@services/entity-fetch'
import { getTopicExperienceSummary } from '@services/experiences/insights'
import app from '../../../app.mts'
import { setAnonymousPublicCacheHeaders } from '../../../cache-headers.mts'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../../response-helpers.mts'

app.route('/api/v1/topics/:idOrSlug/experience-summary').get(async (ctx: Context) => {
  const currentUser = await getOptionalAuthAndRateLimit(
    ctx,
    'GET:/api/v1/topics/:idOrSlug/experience-summary',
  )
  validateRequestContract(ctx, 'GET:/api/v1/topics/:idOrSlug/experience-summary', {
    path: ctx.params,
  })
  const topic = await getTopicByAnyCached(ctx.params.idOrSlug!)
  if (!topic) ctx.throw(404, 'Topic not found')

  const experience_summary = await getTopicExperienceSummary(topic.id)
  setAnonymousPublicCacheHeaders(ctx, currentUser)
  ctx.json({ experience_summary })
})
