import type { EntityRelationEntityType } from './entity-relations-config-types.mts'
import type { EntityRelationPredicateType } from './entity-relations-config-predicates.mts'
import { NEWEST_URL_VOUCHES_INDEX } from './entity-relations-config-indexes.mts'

export type EntityRelationPrimaryKeyIncludeColumn =
  | 'created_by_id'
  | 'created_at'
  | 'deleted_at'
  | 'deleted_by_id'

type EntityRelationOptions = {
  /**
   * Additional SQL index statements to emit after the standard indexes for this relation table.
   * Use this for query-specific indexes on config-generated tables that cannot live in migrations/
   * because the table does not exist until the config-driven generator runs.
   * Each entry must be a complete SQL statement ending with a semicolon.
   */
  extra_indexes?: string[]
  /**
   * Non-key columns to append via `INCLUDE (...)` on the generated `(subject_id, object_id)`
   * primary key index so ordered keyset walks can stay index-only without adding another index.
   */
  primary_key_include_columns?: readonly EntityRelationPrimaryKeyIncludeColumn[]
}

type EntityRelations = Partial<
  Record<
    EntityRelationEntityType,
    Partial<
      Record<EntityRelationEntityType, Record<EntityRelationPredicateType, EntityRelationOptions>>
    >
  >
>

export const entityRelations: EntityRelations = {
  user: {
    post: {
      save: {},
      follow: {},
      subscribe: {},
      hide: {},
      read: {},
      mentioned: {},
    },
    experience_series: {
      follow: {},
      subscribe: {},
    },
    topic: {
      category: {},
      follow: {},
      block: {},
      mute: {},
      dismiss_recommendation: {},
      subscribe_posts: {},
      subscribe_rss_feed_items: {},
    },
    user: {
      follow: {},
      subscribe: {},
      mute: {},
      block: {},
      dismiss_recommendation: {},
    },
    rss_feed: {
      follow: {
        extra_indexes: [
          // Time-window counts for trending feeds. object_id is included so the trending
          // aggregate can stay index-only, but it is not a key: a (created_at, object_id) key lets PostgreSQL
          // 18 skip-scan object equality. The collaborative arm then incremental-sorts every
          // follower of a popular feed before LIMIT, because that order is not
          // (object_id, created_at DESC, subject_id DESC). Newest-follower lookups use
          // idx_relation__user__follow__rss_feed__object__newest.
          `CREATE INDEX IF NOT EXISTS idx_relation__user__follow__rss_feed__created_at
ON relation__user__follow__rss_feed (created_at) INCLUDE (object_id)
WHERE deleted_at IS NULL;`,
          // Newest followers of one feed; the recommended RSS feeds collaborative arm reads the
          // newest M co-followers per seed feed from this ordering.
          `CREATE INDEX IF NOT EXISTS idx_relation__user__follow__rss_feed__object__newest
ON relation__user__follow__rss_feed (object_id, created_at DESC, subject_id DESC)
WHERE deleted_at IS NULL;`,
        ],
      },
      subscribe: {},
      mute: {},
    },
    rss_feed_item: {
      save: {},
      hide: {},
      read: {},
    },
    url: {
      save: {},
      vouch: { extra_indexes: [NEWEST_URL_VOUCHES_INDEX] },
    },
    url_hostname: {
      block: {},
      mute: {},
    },
    community: {
      save: {},
      proxy_follow: {},
      proxy_mute: {},
    },
    list: {
      follow: {},
    },
  },
  post: {
    topic: {
      category: {
        extra_indexes: [
          `CREATE INDEX IF NOT EXISTS idx_relation__post__category__topic__positive_object
ON relation__post__category__topic ((CASE WHEN deleted_at IS NULL AND votes_score_net > 0 THEN object_id END), subject_id)
WHERE deleted_at IS NULL AND votes_score_net > 0;`,
        ],
      },
      mentioned: {},
    },
    topic_alias: {
      category: {
        extra_indexes: [
          `CREATE INDEX IF NOT EXISTS idx_relation__post__category__topic_alias__positive_object
ON relation__post__category__topic_alias ((CASE WHEN deleted_at IS NULL AND votes_score_net > 0 THEN object_id END), subject_id)
WHERE deleted_at IS NULL AND votes_score_net > 0;`,
        ],
      },
    },
    post: {
      related: {},
      mentioned: {},
    },
    url: {
      related: {},
    },
    user: {
      mentioned: {},
    },
  },
  topic: {
    topic: {
      related: {},
      category: {},
      publisher_type: {},
      // Covering deleted_at lets topic-merge parent preflight pages walk the PK index-only without sorting.
      parent: {
        primary_key_include_columns: ['deleted_at'],
      },
    },
    post: {
      faq: {},
      related: {},
      mentioned: {},
    },
    url: {
      related: {},
      faq: {},
      guide: {},
      landing_page: {},
      terms_of_service: {},
    },
  },
  rss_feed_item: {
    topic: {
      category: {},
    },
    topic_alias: {
      category: {},
    },
  },
  community: {
    topic: {
      mute: {},
    },
    url_hostname: {
      mute: {},
    },
  },
  list: {},
  topic_alias: {},
  url: {},
  image: {},
  // Inbound-only: a remote ActivityPub actor following a local user. Written exclusively by the
  // signature-verified inbox receiver (Phase C2) — never reachable from the generic entity-relations
  // API (see the subject_type === 'remote_actor' rejection in api/v1/entity-relations/entity-relations.mts).
  // Outbound (local user -> remote actor) is a separate concern deferred to the delivery phase.
  remote_actor: {
    user: {
      follow: {
        extra_indexes: [
          `CREATE INDEX IF NOT EXISTS idx_relation__remote_actor__follow__user__active_reverse
ON relation__remote_actor__follow__user (object_id, subject_id)
WHERE deleted_at IS NULL;`,
        ],
      },
    },
  },
}
