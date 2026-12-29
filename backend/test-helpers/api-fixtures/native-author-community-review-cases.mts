import { timestamp } from './data.mts'
import { author as baseAuthor } from './native-comment-thread-posts.mts'
import type { ApiFixtureCase } from './types.mts'

const postId = '70000000-0000-7000-8000-000000005500'
const communityId = '70000000-0000-7000-8000-000000005501'
const removedPostId = '70000000-0000-7000-8000-000000005502'
const rejectedPostId = '70000000-0000-7000-8000-000000005503'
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

const removedSlug = 'removed-community-post'
const rejectedSlug = 'rejected-community-post'
const { can_edit_content, can_delete, ...readOnlyPost } = body.post

/** What a community moderator, not the author, reads on a post removed from their community. */
const moderatorRemovedBody = {
  ...body,
  post: {
    ...readOnlyPost,
    id: removedPostId,
    title: 'Removed community post',
    markdown: 'Text a moderator removed',
    slug: removedSlug,
  },
  html: '<p>Text a moderator removed</p>',
  post_election: { ...body.post_election, id: removedPostId },
  post_metrics: { ...body.post_metrics, id: removedPostId },
  community_review_state: 'community_removed',
}

/** What an author reads on their own waiting post after a community moderator rejected it. */
const authorRejectedBody = {
  ...body,
  post: {
    ...readOnlyPost,
    id: rejectedPostId,
    title: 'Rejected community post',
    markdown: 'Text a moderator rejected',
    slug: rejectedSlug,
  },
  html: '<p>Text a moderator rejected</p>',
  post_election: { ...body.post_election, id: rejectedPostId },
  post_metrics: { ...body.post_metrics, id: rejectedPostId },
  community_review_state: 'community_rejected',
  community_rejection_reason: 'Off topic for this community.',
}

function postReadCase(id: string, readSlug: string, response: unknown, testFile: string) {
  return {
    id,
    method: 'GET' as const,
    path: `/api/v1/posts/${readSlug}`,
    route: {
      routeTemplate: '/api/v1/posts/:postIdOrSlug',
      pathParams: { postIdOrSlug: readSlug },
    },
    auth: 'fixture-user' as const,
    consumers: ['swift-core' as const, 'swift-ui' as const, 'dotnet-core' as const],
    status: 200,
    body: response,
    migratedFrom: [`backend/api/v1/posts/__tests__/${testFile}`],
  }
}

const reviewId = '70000000-0000-7000-8000-000000005504'
const reviewSlug = 'two-topic-review'

// A hidden rating can leave a gap in the order indexes of the visible snapshot.
const visibleRatings = [
  {
    id: '70000000-0000-7000-8000-000000005510',
    name: 'Rail',
    slug: 'rail',
    rating: 4,
    order_index: 0,
  },
  {
    id: '70000000-0000-7000-8000-000000005511',
    name: 'Ferry',
    slug: 'ferry',
    rating: 2,
    order_index: 2,
  },
].map(({ id, name, slug, rating, order_index }) => ({
  topic_id: id,
  rating,
  order_index,
  category_slug: null,
  updated_at: timestamp,
  topic: {
    __entity_type: 'topic',
    id,
    name,
    slug,
    markdown: '',
    topic_type: 'topic',
    is_noindexed: false,
    should_allow_reviews: true,
    created_at: timestamp,
    hostname_id: null,
    homepage_url_id: null,
    logo_image_id: null,
    hero_image_id: null,
    logo_image_placement: null,
    hero_image_placement: null,
    rewards_program_id: null,
    referral_program_id: null,
    referral_program_slug: null,
    lingua_rs_detected_language: null,
    experience_template_key: null,
  },
}))

export const nativeAuthorCommunityReviewApiFixtureCases: ApiFixtureCase[] = [
  postReadCase(
    'native.posts.author-review.ratings',
    reviewSlug,
    {
      ...body,
      post: {
        ...body.post,
        id: reviewId,
        slug: reviewSlug,
        post_type: 'review',
        title: 'Rail and ferry',
        markdown: 'Comparing two routes',
        review_topic_ratings: visibleRatings,
      },
      html: '<p>Comparing two routes</p>',
      post_election: { ...body.post_election, id: reviewId },
      post_metrics: { ...body.post_metrics, id: reviewId },
    },
    'post-ratings-replacement.test.mts',
  ),
  ...(
    [
      ['pending-approval', 'pending_approval'],
      ['automod-held', 'automod_held'],
    ] as const
  ).map(([name, state]) =>
    postReadCase(
      `native.posts.author-community-review.${name}`,
      slug,
      { ...body, community_review_state: state },
      'post.author-unpublished-community-post.test.mts',
    ),
  ),
  postReadCase(
    'native.posts.author-community-review.community-rejected',
    rejectedSlug,
    authorRejectedBody,
    'post.author-rejected-community-post.test.mts',
  ),
  postReadCase(
    'native.posts.moderator-removed-community-post',
    removedSlug,
    moderatorRemovedBody,
    'post.moderator-removed-community-post.test.mts',
  ),
]
