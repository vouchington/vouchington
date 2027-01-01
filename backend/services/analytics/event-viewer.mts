import type { EventClientFields } from '@data-stores/analytics'
import type { ClientHeaders } from '@ts-shared/request-client-info'

/** Who sent an event, and from which app. */
export interface EventViewer {
  sessionId: string
  userId?: string
  client?: Pick<ClientHeaders, 'client' | 'platform' | 'appVersion'>
}

export function eventClientFields(client: EventViewer['client']): EventClientFields {
  return { client: client?.client, platform: client?.platform, app_version: client?.appVersion }
}
