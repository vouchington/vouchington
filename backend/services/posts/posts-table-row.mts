import type { PostBroadcast, PostPrivacy, PostType } from '@voucha/types/entities/post'

import type { ContentCreationChannel } from '@voucha/types/entities/content-provenance'

// `INSERT INTO posts ... RETURNING *` reads table `posts`, not `view_posts`.
// Column nullability follows the posts table creator in 0070-00-00-posts-feed-content.sql.
// node-pg parses timestamptz as Date, bytea as Buffer, xid8/tsvector as text, and vector as number[].
export type PostsTableRow = {
  id: string
  created_via: ContentCreationChannel
  created_via_oauth_client_id: string | null
  post_type: PostType
  title: string
  markdown: string
  ai_summary_markdown: string
  parent_post_id: string | null
  root_post_id: string | null
  broadcast: PostBroadcast
  privacy: PostPrivacy
  is_anonymous: boolean
  community_id: string | null
  votes_snapshot_xmax: string | null
  votes_snapshot_xip_count: number | null
  votes_score_up: number
  votes_score_none: number
  votes_score_down: number
  votes_count_up: number
  votes_count_none: number
  votes_count_down: number
  votes_score_sort: number | null
  votes_score_net: number | null
  clearance_version: string
  clearance_changed_at: Date | null
  clearance_changed_by_id: string | null
  clearance_public_reason_code: string | null
  clearance_is_platform_override: boolean
  has_creation_moderation_bypass: boolean
  approved_at: Date | null
  rejected_at: Date | null
  in_review_at: Date | null
  created_by_id: string | null
  created_at: Date | null
  updated_at: Date
  updated_by_id: string | null
  deleted_at: Date | null
  deleted_by_id: string | null
  archived_at: Date | null
  archived_by_id: string | null
  experience_template_key: string | null
  experience_series_id: string | null
  structured_data: unknown
  url_id: string | null
  creation_source_url_id: string | null
  declared_language: string | null
  lingua_rs_detected_language: string | null
  lingua_rs_content_sha256: Buffer | null
  lingua_rs_input_sha256: Buffer | null
  lingua_rs_results: unknown
  lingua_rs_detected_at: Date | null
  gemini_embedding_2_content_sha256: Buffer
  gemini_embedding_2_input_sha256: Buffer | null
  gemini_embedding_2_embedding: number[] | null
  gemini_embedding_2_embedding_created_at: Date | null
  gemini_embedding_2_input_token_count: number | null
  ban_evasion_post_embedding_input_sha256: Buffer | null
  llm_moderation_content_sha256: Buffer
  search_vector: string | null
}

type InsertedPost = {
  id: string
  title: string
  markdown: string
  ai_summary_markdown: string
  broadcast: PostBroadcast
  privacy: PostPrivacy
  is_anonymous: boolean
  declared_language: string | null
  deleted_at: Date | null
  archived_at: Date | null
}

// Check the inferred write result before enriching it into a Post.
export type InsertProjection<Row, Kind extends 'post' | 'story'> = ExactRow<
  Row,
  InsertedPost &
    (Kind extends 'post'
      ? { community_id: string | null; root_post_id: string | null }
      : { structured_data: unknown; experience_template_key: string | null })
>

type ExactRow<Row, Expected> =
  (<T>(value: T) => T extends Row ? 1 : 2) extends <T>(
    value: T,
  ) => T extends { [K in keyof Expected]: Expected[K] } ? 1 : 2
    ? Row
    : never
