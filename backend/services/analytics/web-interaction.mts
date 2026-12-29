import { emit } from '@data-stores/analytics'
import type { InteractionEvent } from '@ts-shared/utils/analytics-event'

export function recordWebInteraction(
  { type: interaction, ...fields }: InteractionEvent,
  { sessionId, userId }: { sessionId: string; userId?: string },
): void {
  const now = new Date()
  emit('web_interaction', {
    interaction,
    ...fields,
    event_id: crypto.randomUUID(),
    event_time: now,
    event_date: now.toISOString().slice(0, 10),
    env: process.env.NODE_ENV ?? 'development',
    session_id: sessionId,
    user_id: userId,
  })
}
