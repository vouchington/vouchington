import { timestamp } from './data.mts'
import { author as baseAuthor } from './native-comment-thread-posts.mts'
import type { ApiFixtureCase } from './types.mts'

const postId = '70000000-0000-7000-8000-000000005500'
const communityId = '70000000-0000-7000-8000-000000005501'
const slug = 'waiting-community-post'
const author = { ...baseAuthor, use_display_name_from: 'username', display_account: null }

/** What an author reads on their own community post before the community publishes it. */
const body = {
  post: {
    __entity_type: 'post',
    id: postId,
    post_type: 'discussion',
    title: 'Waiting community post',
    markdown: 'Text the community has not published',
    ai_summary_markdown: '',
    root_post_id: null,
    parent_post_id: null,
    broadcast: 'everyone',
    privacy: 'public',
    is_anonymous: false,
    created_at: timestamp,
    updated_at: timestamp,
    created_by: author,
    updated_by: author,
    slug,
    review_topic_ratings: null,
    post_related_topics: [],
    post_hashtags: [],
    post_explicit_categories: [],
    images: [],
    community_id: communityId,
    experience_template_key: null,
    created_by_id: author.id,
    updated_by_id: author.id,
    deleted_at: null,
    deleted_by_id: null,
    is_flagged_by_openai_omni_moderation: null,
    clearance_status: 'approved',
    clearance_updated_at: timestamp,
    topic_recommendation: null,
    archived_at: null,
    archived_by_id: null,
    approved_at: timestamp,
    rejected_at: null,
    in_review_at: null,
    declared_language: null,
    lingua_rs_detected_language: null,
    url_id: null,
    locked_at: null,
    locked_by_id: null,
    clearance_reason: null,
    proof_verified: false,
    structured_data: null,
    can_edit_content: true,
    can_delete: true,
  },
  html: '<p>Text the community has not published</p>',
  author_aside: {
    about_html: '',
    lingua_rs_detected_language: null,
    profile_links: [],
    is_following: false,
  },
  election_vote: null,
  post_hacker_news_references: {},
  post_election: {
    __entity_type: 'post_election',
    id: postId,
    votes_score_net: 0,
    votes_count_up: 0,
    votes_count_down: 0,
  },
  communities: {
    [communityId]: { id: communityId, name: 'Fixture community', slug: 'fixture-community' },
  },
  post_metrics: {
    __entity_type: 'post_metrics',
    id: postId,
    count: { descendants: 0, children: 0 },
    updated_at: timestamp,
    bookmarks: { follow: 0, save: 0 },
  },
}

export const nativeAuthorCommunityReviewApiFixtureCases: ApiFixtureCase[] = (
  [
    ['pending-approval', 'pending_approval'],
    ['automod-held', 'automod_held'],
  ] as const
).map(([name, state]) => ({
  id: `native.posts.author-community-review.${name}`,
  method: 'GET',
  path: `/api/v1/posts/${slug}`,
  route: { routeTemplate: '/api/v1/posts/:postIdOrSlug', pathParams: { postIdOrSlug: slug } },
  auth: 'fixture-user',
  consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
  status: 200,
  body: { ...body, community_review_state: state },
  migratedFrom: ['backend/api/v1/posts/__tests__/post.author-unpublished-community-post.test.mts'],
}))
