import { DynamicConfig } from '@data-stores/valkey'
import onError from '@modules/on-error'

export type PostContentLimitsConfig = {
  experience_topic_ids_max_items: number
  review_experience_links_max_items: number
  review_topic_ratings_max_items: number
  post_images_max: number
  post_markdown_max_length: number
}

export const POST_CONTENT_LIMITS_CONFIG_KEY = 'post-content-limits-config'

export const DEFAULT_POST_CONTENT_LIMITS: PostContentLimitsConfig = {
  experience_topic_ids_max_items: 5,
  review_experience_links_max_items: 20,
  review_topic_ratings_max_items: 5,
  post_images_max: 20,
  post_markdown_max_length: 40_000,
}

const fieldTypes: Record<keyof PostContentLimitsConfig, 'number'> = {
  experience_topic_ids_max_items: 'number',
  review_experience_links_max_items: 'number',
  review_topic_ratings_max_items: 'number',
  post_images_max: 'number',
  post_markdown_max_length: 'number',
}

export const POST_CONTENT_LIMITS_MIN_VALUES: PostContentLimitsConfig = {
  experience_topic_ids_max_items: 1,
  review_experience_links_max_items: 1,
  review_topic_ratings_max_items: 2,
  post_images_max: 1,
  // Stays above the shortest review the site accepts.
  post_markdown_max_length: 1_000,
}

export const POST_CONTENT_LIMITS_MAX_VALUES: PostContentLimitsConfig = {
  experience_topic_ids_max_items: 100,
  review_experience_links_max_items: 100,
  review_topic_ratings_max_items: 100,
  // Stored images per post are read back with this bound, so it also caps one post's image read.
  post_images_max: 50,
  // Four-byte characters at this length fill the 1 MB request body limit.
  post_markdown_max_length: 250_000,
}

export const postContentLimitsConfig = new DynamicConfig({
  key: POST_CONTENT_LIMITS_CONFIG_KEY,
  fieldTypes,
  defaultFields: DEFAULT_POST_CONTENT_LIMITS,
})

export function getPostContentLimitsConfig(): PostContentLimitsConfig {
  const fields = postContentLimitsConfig.getFields()
  const result = { ...DEFAULT_POST_CONTENT_LIMITS }
  for (const key of Object.keys(DEFAULT_POST_CONTENT_LIMITS) as Array<
    keyof PostContentLimitsConfig
  >) {
    const value = fields[key]
    if (value === undefined) continue
    if (
      Number.isInteger(value) &&
      (value as number) >= POST_CONTENT_LIMITS_MIN_VALUES[key] &&
      (value as number) <= POST_CONTENT_LIMITS_MAX_VALUES[key]
    ) {
      result[key] = value as number
    } else {
      onError(
        new Error(`Invalid post content limits config field ${key}: ${JSON.stringify(value)}`),
      )
    }
  }
  return result
}
