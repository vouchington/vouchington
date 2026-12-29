import { emit } from '@data-stores/analytics'
import type { AnalyticsEvent } from '@ts-shared/utils/analytics-event'

export function recordWebImpression(
  { type: _type, ...fields }: Extract<AnalyticsEvent, { type: 'impression' }>,
  { sessionId, userId }: { sessionId: string; userId?: string },
): void {
  const now = new Date()
  emit('web_impression', {
    ...fields,
    event_id: crypto.randomUUID(),
    event_time: now,
    event_date: now.toISOString().slice(0, 10),
    env: process.env.NODE_ENV ?? 'development',
    session_id: sessionId,
    user_id: userId,
  })
}
