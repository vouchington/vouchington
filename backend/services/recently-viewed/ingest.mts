import { recordWebClick, recordPageView } from '@services/analytics'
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
): Promise<void> {
  const viewer = { sessionId, userId: userId ?? undefined }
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
      case 'click':
        recordWebClick({
          ...viewer,
          pageKind: event.page_kind,
          pageId: event.page_id,
          targetKind: event.target_kind,
          targetId: event.target_id,
          groupMemberId: event.page_kind === 'landing_page' ? event.group_member_id : undefined,
        })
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
