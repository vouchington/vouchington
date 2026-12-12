import { getPaginationLimits } from '@services/pagination'

export type SearchSystemArgs = {
  search?: string
  text_search_query?: string
  semantic_search_query?: string
  limit?: number
  similar_post_id?: string
  similar_topic_id?: string
  similar_rss_feed_item_id?: string
}

export function clampToolLimit(
  value: number | undefined,
  defaultLimit: number,
  maxLimit: number,
): number {
  const bounds = getPaginationLimits(defaultLimit, maxLimit)
  return Math.min(Math.max(1, Math.floor(value ?? bounds.default)), bounds.max)
}

/** `search` is shorthand for setting both the text and the semantic query to the same value. */
export function expandHybridSearchArgs(args: SearchSystemArgs): {
  text_search_query?: string
  semantic_search_query?: string
} {
  let text_search_query = args.text_search_query
  let semantic_search_query = args.semantic_search_query

  if (typeof args.search === 'string' && args.search.length > 0) {
    text_search_query ??= args.search
    semantic_search_query ??= args.search
  }

  return { text_search_query, semantic_search_query }
}

export function buildSearchToolSchemaProperties(): Record<string, unknown> {
  return {
    search: {
      type: 'string',
      description:
        'Hybrid search shortcut. Same as setting both text_search_query and semantic_search_query to this value.',
    },
    text_search_query: {
      type: 'string',
      description: 'Text/keyword query for exact or lexical matching',
    },
    semantic_search_query: {
      type: 'string',
      description: 'Natural language query for semantic similarity search',
    },
    similar_post_id: {
      type: 'string',
      description: 'Find results similar to a post ID using embeddings',
    },
    similar_topic_id: {
      type: 'string',
      description: 'Find results similar to a topic ID using embeddings',
    },
    similar_rss_feed_item_id: {
      type: 'string',
      description: 'Find results similar to an RSS feed item UUID',
    },
  }
}
