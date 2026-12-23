import type { PageInfo } from '@voucha/types/pagination'

export type ReviewQueuePost = {
  id: string
  title: string
  post_label: string
  declared_language: string | null
  lingua_rs_detected_language: string | null
  slug: string | null
  markdown_preview: string
  post_type: string
  /** Null for an anonymous post unless the viewer may see its author. */
  created_by_id: string | null
  created_at: Date
  root_post_id: string | null
  root_post_type: string | null
  root_slug: string | null
  clearance_status: string
  clearance_updated_at: Date | null
  moderation_summary: {
    disposition: 'pass' | 'review' | 'reject' | 'incomplete' | null
    reason_codes: string[]
    evidence_summary: {
      flagged_category_count: number
      signal_count: number
    }
  }
  media_reveal: {
    requires_reveal: boolean
    images: Array<{
      image_id: string
      placement_id: string
      placement_revision: number
      order_index: number
      caption: string
    }>
  }
}

export type SearchReviewQueueOptions = {
  limit: number
  after?: string | null
}

export type SearchReviewQueueResult = {
  results: ReviewQueuePost[]
  page_info: PageInfo
}
