import type { DEFAULT_READER_LIMITS } from '@ts-shared/utils/reader-limits'

/** The server's configured content caps, read from `GET /api/v1/content-limits`. */
export type ContentLimitsResponse = {
  post_images_max: number
  post_markdown_max_length: number
  review_experience_links_max_items: number
  copyright_claimant_targets_max: number
  follower_distribution_recipients_max: number
  follower_distribution_note_max?: number
  reader: typeof DEFAULT_READER_LIMITS
}
