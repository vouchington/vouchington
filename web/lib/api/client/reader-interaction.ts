import {
  INTERACTION_TEXT_LIMIT,
  type InteractionEvent,
  type SearchKind,
  type FilterKind,
} from '@ts-shared/utils/analytics-event'
import { queueEvent } from './events'

export function recordModal(
  ...[type, target_id, method]:
    | ['open', string]
    | ['open' | 'close', string, 'click' | 'button' | 'key']
) {
  if (method === undefined) queueEvent({ type: 'open', target_kind: 'rss_feed_item', target_id })
  else queueEvent({ type, target_kind: 'rss_feed_item', target_id, method })
}

// Each load replaces the previous source's handler, even if that source never played.
export function observePlayback(
  media: HTMLMediaElement,
  target_kind: 'post' | 'rss_feed_item',
  target_id: string | undefined,
) {
  if (!target_id) return
  const started = () => {
    if (media.isConnected) queueEvent({ type: 'play', target_kind, target_id })
  }
  media.addEventListener('playing', started, { once: true })
  media.addEventListener('loadstart', () => media.removeEventListener('playing', started), {
    once: true,
  })
}

// JSON Schema counts Unicode code points. Stop before a surrogate pair would be split.
function eventText(value: string) {
  if (value.length <= INTERACTION_TEXT_LIMIT) return value
  let end = 0
  let count = 0
  for (const character of value) {
    end += character.length
    if (++count === INTERACTION_TEXT_LIMIT) break
  }
  return value.slice(0, end)
}

export function recordSearch(search_kind: SearchKind, query: string) {
  if (query) queueEvent({ type: 'search', search_kind, search_text: eventText(query) })
}

export function recordFilter(
  search_kind: FilterKind,
  filter_name: Extract<InteractionEvent, { type: 'filter' }>['filter_name'],
  value: string,
) {
  queueEvent({ type: 'filter', search_kind, filter_name, filter_value: eventText(value) })
}
