import {
  recordWebClick,
  recordWebImpression,
  recordWebInteraction,
  recordPageView,
} from '@services/analytics'
import type { EventViewer } from '@services/analytics/event-viewer'
import { resolveUtmSource } from '@ts-shared/utm'
import type { AnalyticsEvent } from '@ts-shared/utils/analytics-event'
import { addRecentlyViewed } from './add.mts'

type PageView = Extract<AnalyticsEvent, { type: 'page_view' }>

function attribution(event: PageView) {
  if (event.page_kind !== 'landing_page') return {}
  return {
    referrer: event.referrer || undefined,
    utmSource: event.utm_source ? resolveUtmSource(event.utm_source) : undefined,
    utmMedium: event.utm_medium?.toLowerCase().trim(),
    utmCampaign: event.utm_campaign?.toLowerCase().trim(),
    utmContent: event.utm_content?.toLowerCase().trim(),
  }
}

export async function ingestEvents(
  sessionId: string,
  userId: string | null,
  events: readonly AnalyticsEvent[],
  requestStartedAt: number,
  client: EventViewer['client'],
): Promise<void> {
  const viewer: EventViewer = { sessionId, userId: userId ?? undefined, client }
  const views = new Map<PageView['page_kind'], string[]>()
  for (const event of events) {
    switch (event.type) {
      case 'page_view': {
        recordPageView(event.page_kind, { ...viewer, pageId: event.page_id, ...attribution(event) })
        const ids = views.get(event.page_kind) ?? []
        ids.push(event.page_id)
        views.set(event.page_kind, ids)
        break
      }
      case 'impression':
        recordWebImpression(event, viewer)
        break
      case 'click':
        recordWebClick(event, viewer)
        break
      case 'open':
      case 'close':
      case 'play':
      case 'search':
      case 'filter':
        recordWebInteraction(event, viewer)
        break
    }
  }

  // Emit every observation before the independent Valkey write, one script per page kind.
  await Promise.all(
    Array.from(views, ([kind, ids]) =>
      addRecentlyViewed(sessionId, userId, kind, ids, requestStartedAt),
    ),
  )
}
