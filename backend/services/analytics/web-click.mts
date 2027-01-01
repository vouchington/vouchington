import { emit } from '@data-stores/analytics'
import type { AnalyticsEvent } from '@ts-shared/utils/analytics-event'
import { eventClientFields, type EventViewer } from './event-viewer.mts'

export function recordWebClick(
  { type: _type, ...fields }: Extract<AnalyticsEvent, { type: 'click' }>,
  { sessionId, userId, client }: EventViewer,
): void {
  const now = new Date()
  emit('web_click', {
    ...fields,
    event_id: crypto.randomUUID(),
    event_time: now,
    event_date: now.toISOString().slice(0, 10),
    env: process.env.NODE_ENV ?? 'development',
    session_id: sessionId,
    user_id: userId,
    ...eventClientFields(client),
  })
}
