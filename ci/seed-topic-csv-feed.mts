import { isHttpUrlWithoutFragment } from '../backend/modules/utils/urls.mts'

const VALID_FEED_TYPES = new Set(['article', 'podcast', 'video', 'mixed'])

export function* feedFieldFailures(
  file: string,
  row: Record<string, string>,
  slug: string,
  name: string,
): Generator<string> {
  if (row.rss_feed_url && !isHttpUrlWithoutFragment(row.rss_feed_url)) {
    yield `${file}: slug "${slug}" rss_feed_url is invalid`
  }
  if (Boolean(row.rss_feed_url) !== Boolean(row.rss_feed_title)) {
    yield `${file}: slug "${slug}" rss_feed_url and rss_feed_title must be paired`
  }
  if (row.topic_type !== 'rss_feed' && (row.rss_feed_url?.trim() || row.rss_feed_title?.trim())) {
    yield `${file}: slug "${slug}" (type=${row.topic_type}) has an rss feed field`
  }
  yield* rssFeedRequirements(file, row, slug, name)
  yield* feedTypeFailure(file, row, slug)
}

function* rssFeedRequirements(
  file: string,
  row: Record<string, string>,
  slug: string,
  name: string,
): Generator<string> {
  if (row.topic_type !== 'rss_feed') return
  if (!row.parent_slugs?.trim()) yield `${file}: "${slug}" rss_feed missing parent_slugs`
  if (!row.rss_feed_url?.trim()) yield `${file}: "${slug}" rss_feed missing rss_feed_url`
  if (!row.rss_feed_title?.trim()) {
    yield `${file}: "${slug}" rss_feed missing rss_feed_title`
  }
  if (name && /\(https?:\/\//.test(name)) {
    yield `${file}: "${slug}" name "${name}" already contains a URL suffix`
  }
}

function* feedTypeFailure(
  file: string,
  row: Record<string, string>,
  slug: string,
): Generator<string> {
  const feedType = row.feed_type?.trim()
  if (!feedType) return
  if (row.topic_type !== 'rss_feed') {
    yield `${file}: "${slug}" feed_type "${feedType}" set on non-rss_feed topic (type=${row.topic_type})`
    return
  }
  if (!VALID_FEED_TYPES.has(feedType)) {
    yield `${file}: "${slug}" feed_type "${feedType}" is not one of ${[...VALID_FEED_TYPES].join(', ')}`
  }
}
