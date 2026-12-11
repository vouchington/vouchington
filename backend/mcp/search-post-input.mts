import { searchParamsMaxValues } from '@services/search-params/config'
import type { PagedSearchArgs } from './paged-search.mts'
import { CREDIT_CARD_RESULTS, CREDIT_SCORE_RANGES } from '@ts-shared/experiences'
import type { PostSearchSort } from '@services/posts/search/types'
import { topicReferenceSchema, userReferenceSchema } from './entity-reference-schema.mts'
import { VALID_SEARCH_POST_TYPES, type SearchPostType } from '@ts-shared/feed-capabilities'

export const POST_SORTS = [
  'new',
  'best',
  'hot',
  'trending',
  'relevance',
  'following_new',
] as const satisfies readonly PostSearchSort[]

/** The `time_range` option shared by general post search and community post listing tools. */
export const postTimeRangeSchema = {
  type: 'string',
  enum: ['1d', '1w', '1m', '1y', 'all'],
  description: 'Omit for all ages; explicit codes are strict. Community lists default to 1m.',
} as const

/** Public REST post search filters, plus the existing singular post-type convenience. */
export function postSearchFilterSchemaProperties() {
  return {
    sort: {
      type: 'string',
      enum: [...POST_SORTS],
      description: 'Hot/trending decay by age; relevance orders by score then id.',
    },
    post_type: {
      type: 'string',
      enum: [...VALID_SEARCH_POST_TYPES],
    },
    post_types: {
      type: 'array',
      items: { type: 'string', enum: [...VALID_SEARCH_POST_TYPES] },
    },
    categories: {
      type: 'array',
      maxItems: searchParamsMaxValues.max_topic_search_terms,
      items: { type: 'string' },
      description: 'All categories; at most five including category.',
    },
    category: { type: 'string' },
    creator: userReferenceSchema,
    community_id: { type: 'string', format: 'uuid' },
    trending_min_score: {
      type: 'number',
      minimum: 0,
      description: 'Minimum age-decayed score for trending.',
    },
    experience_topic: topicReferenceSchema,
    experience_template_key: { type: 'string' },
    experience_result: { type: 'string', enum: CREDIT_CARD_RESULTS.map(option => option.value) },
    experience_credit_score_range: {
      type: 'string',
      enum: CREDIT_SCORE_RANGES.map(option => option.value),
    },
    review_topic: topicReferenceSchema,
    story_id: { type: 'string', format: 'uuid' },
    topic_recommendation_status: { type: 'string', enum: ['pending', 'approved', 'rejected'] },
    has_hacker_news_references: {
      type: 'boolean',
      description: 'Filter URLs by Hacker News references (true) or their absence (false).',
    },
    time_range: postTimeRangeSchema,
    topic: topicReferenceSchema,
    topics: {
      type: 'array',
      maxItems: searchParamsMaxValues.max_topic_search_terms,
      items: topicReferenceSchema,
      description: 'All topics; at most five with hashtag terms.',
    },
    url: {
      anyOf: [
        { type: 'string', format: 'uuid' },
        { type: 'string', format: 'uri' },
      ],
    },
  }
}

export type SearchPostArgs = PagedSearchArgs & {
  sort?: (typeof POST_SORTS)[number]
  post_type?: SearchPostType
  post_types?: SearchPostType[]
  categories?: string[]
  category?: string
  creator?: string
  community_id?: string
  trending_min_score?: number
  experience_topic?: string
  experience_result?: string
  experience_credit_score_range?: string
  experience_template_key?: string
  review_topic?: string
  topic_recommendation_status?: 'pending' | 'approved' | 'rejected'
  story_id?: string
  has_hacker_news_references?: boolean
  time_range?: '1d' | '1w' | '1m' | '1y' | 'all'
  topic?: string
  topics?: string[]
  url?: string
}
