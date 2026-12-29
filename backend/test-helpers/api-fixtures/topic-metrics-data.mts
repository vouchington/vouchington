import { topic } from './data.mts'

export const topicMetrics = {
  __entity_type: 'topic_metrics',
  id: topic.id,
  count: {
    discussions: 1,
    reviews: 0,
    experiences: 0,
    news: 0,
    latest: 1,
  },
  count_capped: {
    discussions: false,
    reviews: false,
    experiences: false,
    news: false,
    latest: false,
  },
  ratings: {
    count: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
  },
  ratings__updated_at: '2026-01-01T00:00:00Z',
  bookmarks: { follow: 0 },
  bookmarks__updated_at: '2026-01-01T00:00:00Z',
}

// The full view omits the referral slug included in embedded topic references.
export function detailTopic<T extends { referral_program_slug: string | null }>(row: T) {
  const { referral_program_slug: _slug, ...fields } = row
  return { experience_template_key: null, ...fields }
}

export function listTopic<T extends { referral_program_slug: string | null }>(row: T) {
  return { ...detailTopic(row), default_subpage: 'posts' }
}

export const topicMetricsFor = (id: string) => ({ ...topicMetrics, id })
