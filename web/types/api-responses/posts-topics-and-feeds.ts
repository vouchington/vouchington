import type * as Api from './shared'
import type { PaginatedResponse } from './pagination-and-entities'
import type { HackerNewsReferenceCounts, HackerNewsReferenceDetail } from '../hacker-news'
import type { PostExperienceFacts, ReviewLinkedExperience } from '@voucha/types/entities/experience'

type Post = Api.Post
type PostMetrics = Api.PostMetrics
type PostSearchResult = Api.PostSearchResult
type PostElection = Api.PostElection
type ElectionVote = Api.ElectionVote
type AuthorAside = Api.AuthorAside
type Topic = Api.Topic
type TopicContentUpdate = Api.TopicContentUpdate
type TopicMetrics = Api.TopicMetrics
type TopicSearchResult = Api.TopicSearchResult
type TopicElection = Api.TopicElection
type TopicExperienceInsights = Api.TopicExperienceInsights
type AgentModeration = Api.AgentModeration
type AgentModerationElection = Api.AgentModerationElection
type PublicUser = Api.PublicUser
type RssFeedItem = Api.RssFeedItem
type RssFeedItemElection = Api.RssFeedItemElection
type Community = Api.BackendCommunity
import type { UrlEmbed } from './url-embed'
export type { CrawlerHtmlStructuredObject, ResolvedEmbed, UrlEmbed } from './url-embed'

/** Posts search/list response body */
export type PostsResponseBody = PaginatedResponse<PostSearchResult> & {
  posts: Record<string, Post>
  posts_metrics: Record<string, PostMetrics>
  post_elections?: Record<string, PostElection>
  communities?: Record<string, Pick<Community, 'id' | 'name' | 'slug'>>
  markdown_to_html?: Record<string, string>
  post_moderations?: Record<string, AgentModeration[]>
  agent_moderation_elections?: Record<string, AgentModerationElection>
  users?: Record<string, PublicUser>
  post_link_embeds?: Record<string, UrlEmbed>
  post_hacker_news_references?: Record<string, HackerNewsReferenceCounts>
  post_experience_facts?: Record<string, PostExperienceFacts>
}

/** The minimum marker applies to the whole page, outside the cached topic metrics. */
export type TopicsResponseBody = PaginatedResponse<TopicSearchResult> &
  Api.PublicCounts & {
    topics: Record<string, Topic>
    topics_metrics: Record<string, TopicMetrics>
    topic_elections?: Record<string, TopicElection>
    markdown_to_html?: Record<string, string>
  }

export interface TopicsSearchResponseBody extends TopicsResponseBody {
  election_votes?: Record<string, ElectionVote>
}

/** Single post response */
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

/** Single topic response */
export interface TopicResponseBody extends Api.PublicCounts {
  topic: Topic
  topic_redirect?: {
    source_topic_id: string
    source_topic_slug: string
    source_topic_type: Topic['topic_type']
    destination_topic_id: string
  }
  html: string
  topic_metrics?: TopicMetrics
  experiences_indexable?: boolean
  topic_election?: TopicElection | null
  election_vote?: ElectionVote | null
  topic_content_update?: TopicContentUpdate | null
  topic_categories: string[]
  topic_parents?: Topic[]
  topic_children?: Topic[]
  topic_children_page_info: Api.PageInfo
  topic_parents_page_info: Api.PageInfo
  topic_children_total_count: number
  topic_parents_total_count: number
  bookmarks?: Record<string, Record<string, boolean>>
}

/** Topic compare response */
export interface TopicCompareResponseBody extends Api.PublicCounts {
  topics: Record<string, Topic>
  topic_metrics: Record<string, TopicMetrics>
  topic_elections: Record<string, TopicElection>
  topic_categories: Record<string, string[]>
  experience_insights: Record<string, TopicExperienceInsights>
  bookmarks?: Record<string, Record<string, boolean>>
  election_votes?: Record<string, ElectionVote>
}

// Single-entity mutation response types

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

export interface TopicMutationResponseBody {
  topic: Topic
}

export type { TopicMergeResponseBody } from './topic-merges'

export interface RssFeedResponseBody {
  rss_feed: Record<string, unknown>
}

export interface RssFeedRefreshResponseBody {
  success: true
  message: string
  rss_feed_id: string
  force: boolean
}

export type CreateSourceResponseBody = import('@/types/rss-feed-imports').RssFeedImportSubmission

export interface FollowContextUsers {
  total: number
  users: PublicUser[]
}

export interface EntityFollowContextResponseBody {
  positive_by_following: FollowContextUsers
  negative_by_following: FollowContextUsers
}

export interface TopicFollowerContext extends FollowContextUsers {
  total_is_exact?: boolean
  next_cursor?: string | null
}

export type TopicFollowContextResponseBody = EntityFollowContextResponseBody & {
  following_topic_followers: TopicFollowerContext
}

export interface UserVouchContextResponseBody {
  positive_by_following: FollowContextUsers
  negative_by_following: FollowContextUsers
  election_vote: ElectionVote | null
}

export interface RssFeedItemResponseBody {
  rss_feed_item: RssFeedItem
  rss_feed_item_election?: RssFeedItemElection | null
  content_html: string | null
  rss_feed_item_thumbnail_url?: Record<string, string>
  rss_feed_item_embeds?: Record<string, UrlEmbed>
  rss_feed_item_hacker_news_references?: Record<string, HackerNewsReferenceDetail>

  election_vote?: ElectionVote | null
  bookmarks?: Record<string, Record<string, boolean>>
}
