import { queueEvent } from './events'

export function trackLandingPageVisit(
  landingPageId: string,
  data: {
    referrer?: string
    utm_source?: string
    utm_medium?: string
    utm_campaign?: string
    utm_content?: string
  },
): void {
  queueEvent({ type: 'page_view', page_kind: 'landing_page', page_id: landingPageId, ...data })
}

export function trackLandingPageClick(
  landingPageId: string,
  data: {
    landing_page_item_id: string
    group_member_id?: string
  },
): void {
  queueEvent({
    type: 'click',
    page_kind: 'landing_page',
    page_id: landingPageId,
    target_kind: 'item',
    target_id: data.landing_page_item_id,
    group_member_id: data.group_member_id,
  })
}
