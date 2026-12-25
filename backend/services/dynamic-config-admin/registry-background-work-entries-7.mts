import { defineBoundedWorkNamespace } from './registry-bounded-work-entry.mts'
import {
  mediaDeliverySafetyWorkConfig,
  mediaDeliverySafetyWorkMaxValues,
} from '@services/media-delivery-safety/work-limits'
import { postsWorkConfig, postsWorkMaxValues } from '@services/posts/work-limits'
import {
  remoteActorsWorkConfig,
  remoteActorsWorkMaxValues,
} from '@services/remote-actors/work-limits'
import { storiesWorkConfig, storiesWorkMaxValues } from '@services/stories/work-limits'
import { topicsWorkConfig, topicsWorkMaxValues } from '@services/topics/work-limits'
import { topicMergeWorkConfig, topicMergeWorkMaxValues } from '@services/topics/merge-work-limits'

export const backgroundWorkRegistryEntries7 = {
  'media-delivery-safety-work-config': defineBoundedWorkNamespace({
    namespace: 'media-delivery-safety-work-config',
    config: mediaDeliverySafetyWorkConfig,
    label: 'Media delivery safety',
    maxValues: mediaDeliverySafetyWorkMaxValues,
    descriptions: {
      max_placements_per_image: 'Maximum active post and public-surface placements per image.',
      recovery_page_size: 'Recovery page size for media delivery safety processing.',
      edge_publish_batch_size:
        'Records claimed, published at the edge and acknowledged together within one claim lease.',
      registry_reconciliation_page_size:
        'Registry reconciliation page size for media delivery safety processing.',
    },
  }),
  'posts-work-config': defineBoundedWorkNamespace({
    namespace: 'posts-work-config',
    config: postsWorkConfig,
    label: 'Posts',
    maxValues: postsWorkMaxValues,
    descriptions: {
      semantic_post_candidate_limit: 'Maximum post candidates in a semantic search window.',
      feed_inspected_row_cap:
        'Maximum sort-index rows inspected per post feed page. Newest-first Communities can also read one page for each joined community.',
      topic_walk_row_cap:
        'Maximum sort-index rows one topic-filtered post search page inspects before it returns a continuation cursor.',
      max_posts_per_url: 'Most related posts shown for each RSS feed item URL.',
      recovery_related_url_page_size:
        'Number of related URLs processed per page during post creation recovery.',
      review_succession_candidate_page_size:
        'Review succession candidate page size for posts processing.',
    },
  }),
  'remote-actors-work-config': defineBoundedWorkNamespace({
    namespace: 'remote-actors-work-config',
    config: remoteActorsWorkConfig,
    label: 'Remote actors',
    maxValues: remoteActorsWorkMaxValues,
    descriptions: {
      follower_inbox_batch_size: 'Follower inbox batch size for remote actors processing.',
      inbound_backlog_cap: 'Maximum pending inbound ActivityPub delivery envelopes.',
    },
  }),
  'stories-work-config': defineBoundedWorkNamespace({
    namespace: 'stories-work-config',
    config: storiesWorkConfig,
    label: 'Stories',
    maxValues: storiesWorkMaxValues,
    descriptions: {
      crawl_effect_page_size: 'Crawl effect page size for stories processing.',
      cluster_candidate_limit:
        'Most nearest-neighbor candidates one story clustering run asks the model about; more raises prompt size and cost.',
    },
  }),
  'topics-work-config': defineBoundedWorkNamespace({
    namespace: 'topics-work-config',
    config: topicsWorkConfig,
    label: 'Topics',
    maxValues: topicsWorkMaxValues,
    descriptions: {
      alias_post_invalidation_batch_size:
        'Alias post invalidation batch size for topics processing.',
      hierarchy_neighbor_eviction_page_size:
        'Neighbor topics read per page when hiding or reviving a topic evicts cached hierarchies.',
      parent_merge_cycle_max_depth:
        'Maximum ancestry depth inspected before a topic merge fails closed.',
      semantic_topic_candidate_limit:
        'Maximum nearest-neighbour topic candidates inspected by semantic topic search.',
      tools_semantic_topic_candidate_limit:
        'Maximum nearest-neighbor topic candidates scanned by topic tools semantic and embedding-anchor searches.',
      top_hashtag_inspected_row_cap: 'Maximum ranked hashtag rows inspected per search page.',
    },
  }),
  'topic-merge-work-config': defineBoundedWorkNamespace({
    namespace: 'topic-merge-work-config',
    config: topicMergeWorkConfig,
    label: 'Topic merges',
    maxValues: topicMergeWorkMaxValues,
    descriptions: {
      page_size: 'Maximum source rows processed by one staged merge page.',
      recovery_stale_seconds:
        'Minimum age since a merge cursor advanced before recovery re-enqueues it.',
    },
  }),
}
