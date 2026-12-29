import type { PublicContentProvenance, StaffContentProvenance } from './content-provenance.mts'
import type { Topic } from './topic.mts'

// Local, non-exported duplicates of @services/urls/types#EmbeddedViewUrl and
// @services/urls-hostnames/types#PublicViewHostname field shapes. Entity files here must have zero
// dependency on @services/* — see topic.mts's PublicViewHostname for the same established pattern.
type PublicViewHostname = {
  __entity_type: 'hostname'
  id: string
  hostname: string
  topic_id: string | null
}

type EmbeddedViewUrl = {
  __entity_type: 'url'
  id: string
  hostname: PublicViewHostname
  canonical_url_id: string | null
  url: string
  pathname: string
  search_params: Record<string, string>
}

type ViewRootUrl = {
  id?: string
  url: string
}

type ViewPublisherTypeTopic = {
  id: string
  slug: string
  topic_type: string
  name: string
}

type PodcastShow = {
  description: string | null
  itunes_author: string | null
  itunes_owner_name: string | null
  /** Raw itunes:image href; emitted as an absolute image-host /sideload/ URL at response time. */
  cover_art_url: string | null
  is_explicit: boolean
  itunes_type: 'episodic' | 'serial' | null
}

type RssFeedCategory = {
  category_text: string
  topic_id: string | null
  /** Slug of the resolved topic; null when topic_id is null or the topic is deleted/merged. */
  topic_slug: string | null
}

export type ViewRssFeed = {
  __entity_type: 'rss_feed'
  id: string
  /** Never empty: `withFeedTitle` fills it in when a feed is read. */
  title: string
  is_enabled: boolean
  is_discoverable: boolean
  etag: string | null
  last_modified_at: Date | null
  last_fetched_at: Date | null
  feed_type: 'article' | 'podcast' | 'video' | 'mixed'
  rss_feed_url: EmbeddedViewUrl
  home_page_url: ViewRootUrl | null
  hostname: PublicViewHostname | null
  topic: Topic
  publisher_type: ViewPublisherTypeTopic | null
  /** Podcast show metadata; non-null only when feed_type='podcast' and itunes data is present. */
  podcast_show?: PodcastShow | null
  /** Feed-level Apple itunes:category values, ordered alphabetically. */
  categories?: RssFeedCategory[]
  // Attached per request after the cache read, never stored on the cached feed or in a view.
  provenance?: PublicContentProvenance
  staff_provenance?: StaffContentProvenance
}

/** A feed as `view_rss_feeds` returns it. A publisher can give no title. */
export type RssFeedRow = Omit<ViewRssFeed, 'title'> & { title: string | null }
