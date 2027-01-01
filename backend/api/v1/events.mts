import type { Context } from '@jongleberry/api-server'
import { getOptionalRequestClientInfo } from '@modules/request-client-info'
import { getTrustedClientJa4 } from '@modules/request-client-info/cloudflare-signals'
import { resolveEventSession } from '@services/jwt-session'
import app from '../app.mts'
import { parseJsonBody, validateRequestContract } from '../response-helpers.mts'
import { hasGlobalPrivacyControlHeaders } from '@modules/utils'
import onError from '@modules/on-error'
import { ingestEvents } from '@services/recently-viewed'
import { checkRouteRateLimit } from '@services/route-rate-limits'
import { RuntimeRequestValidatorRegistry } from '@services/runtime-request-validation'
import { ANALYTICS_BATCH_LIMIT, type AnalyticsEvent } from '@ts-shared/utils/analytics-event'

const operation = 'POST:/api/v1/events'

app.route('/api/v1/events').post(async (ctx: Context) => {
  const requestStartedAt = performance.timeOrigin + performance.now()
  ctx.assert(ctx.request.is('json'), 415, 'Invalid Content-Type')
  const body = await parseJsonBody<{ events?: unknown }>(ctx, '64kb')
  const { events } = body
  ctx.assert(
    Array.isArray(events) && events.length > 0 && events.length <= ANALYTICS_BATCH_LIMIT,
    422,
    'Invalid events batch',
  )

  // Use only the session claims. Resolving a current user would query Postgres and the
  // normal mutation preamble would throw 429 instead of acknowledging a dropped batch.
  const { sid, uid } = await resolveEventSession(
    ctx.cookies.get('dt'),
    ctx.cookies.get('st'),
    ctx.req.headers['user-agent'],
    getTrustedClientJa4(ctx.req),
  )
  const { limited } = await checkRouteRateLimit(
    operation,
    { ip: ctx.ip ?? 'unknown', sessionId: sid },
    null,
    { cost: events.length },
  )

  // Check the envelope independently, then use the same compiled contract on each
  // singleton so one malformed event cannot invalidate its siblings.
  validateRequestContract(ctx, operation, { body: { ...body, events: [] } })
  ctx.setStatus(200)
  if (limited || hasGlobalPrivacyControlHeaders(ctx.req.headers)) {
    if (limited) {
      // CloudWatch Embedded Metric Format avoids a network request on the abuse path.
      process.stdout.write(
        `${JSON.stringify({
          _aws: {
            Timestamp: Date.now(),
            CloudWatchMetrics: [
              {
                Namespace: 'Voucha/Analytics',
                Dimensions: [[]],
                Metrics: [{ Name: 'EventsRateLimited', Unit: 'Count' }],
              },
            ],
          },
          EventsRateLimited: events.length,
        })}\n`,
      )
    }
    ctx.json({ accepted: 0, rejected: events.length })
    return
  }

  const valid = events.filter(
    (event): event is AnalyticsEvent =>
      RuntimeRequestValidatorRegistry.shared.validateBody(operation, { events: [event] }) === null,
  )
  if (valid.length) {
    try {
      await ingestEvents(sid, uid ?? null, valid, requestStartedAt, getOptionalRequestClientInfo())
    } catch (err) {
      onError(err instanceof Error ? err : new Error(String(err)))
    }
  }
  ctx.json({ accepted: valid.length, rejected: events.length - valid.length })
})
