import { emit, type WebPageViewRecord } from '@data-stores/analytics'
import { eventClientFields, type EventViewer } from './event-viewer.mts'

interface PageViewOptions extends EventViewer {
  pageId: string
  referrer?: string
  utmSource?: string
  utmMedium?: string
  utmCampaign?: string
  utmContent?: string
}

export function recordPageView(
  pageKind: WebPageViewRecord['page_kind'],
  opts: PageViewOptions,
): void {
  const now = new Date()
  emit('web_page_view', {
    event_id: crypto.randomUUID(),
    event_time: now,
    event_date: now.toISOString().slice(0, 10),
    env: process.env.NODE_ENV ?? 'development',
    page_kind: pageKind,
    page_id: opts.pageId,
    session_id: opts.sessionId,
    user_id: opts.userId,
    referrer: opts.referrer,
    utm_source: opts.utmSource,
    utm_medium: opts.utmMedium,
    utm_campaign: opts.utmCampaign,
    utm_content: opts.utmContent,
    ...eventClientFields(opts.client),
  })
}
