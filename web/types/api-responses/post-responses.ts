import type * as Api from './shared'
import type { HackerNewsReferenceDetail } from '../hacker-news'
import type { ReviewLinkedExperience } from '@voucha/types/entities/experience'
import type { UrlEmbed } from './url-embed'

type Post = Api.Post
type PostMetrics = Api.PostMetrics
type PostElection = Api.PostElection
type ElectionVote = Api.ElectionVote
type AuthorAside = Api.AuthorAside
type Community = Api.BackendCommunity

/**
 * Single post response
 */

export interface PostResponseBody {
  post: Post
  community_review_state?:
    | 'pending_approval'
    | 'automod_held'
    | 'community_rejected'
    | 'community_removed'
  community_rejection_reason?: string
  experience_subject?: {
    individual_id: string
    name: string | null
    is_self: boolean
    awaiting_financial_access: boolean
  } | null
  html: string
  author_aside?: AuthorAside | null
  post_metrics?: PostMetrics
  post_election?: PostElection
  communities?: Record<string, Pick<Community, 'id' | 'name' | 'slug'>>

  election_vote?: ElectionVote
  bookmarks?: Record<string, Record<string, boolean>>
  link_embed?: UrlEmbed | null
  post_hacker_news_references?: Record<string, HackerNewsReferenceDetail>
  review_linked_experiences?: ReviewLinkedExperience[]
  review_editable_linked_experiences?: ReviewLinkedExperience[]
  review_other_anonymity_experiences?: ReviewLinkedExperience[]
  review_saved_experience_link_count?: number
}

// Single-entity mutation response types

export interface DeletePostResponseBody {
  outcome: 'deleted' | 'removed_from_community'
}

export interface PostMutationResponseBody {
  post: Post
  community_post_review?: {
    community_id: string
    post_id: string
    approved_at: string | null
    rejected_at: string | null
    unpublished_at: string | null
  } | null
}
