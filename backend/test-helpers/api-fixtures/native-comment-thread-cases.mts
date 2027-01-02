import { pageInfo } from './data.mts'
import { encodeScopedUuidCursor } from '@modules/pagination'
import {
  anonymousComment,
  nestedComment,
  rootPost,
  topLevelComment,
} from './native-comment-thread-posts.mts'
import {
  anonymousCommentElection,
  bookmarkedPosts,
  markdownToHtml,
  nestedCommentElection,
  nestedCommentVote,
  postMetrics,
  rootPostElection,
  rootPostVote,
  topLevelCommentElection,
  topLevelCommentVote,
} from './native-comment-thread-sidecars.mts'
import { predecessorIssue } from './predecessor-issue.mts'
import type { ApiFixtureCase } from './types.mts'
const postDetailBody = {
  post: {
    ...rootPost,
    can_edit_content: true,
    can_delete: true,
    can_lock: true,
  },
  html: '<p>Root post markdown</p>',
  author_aside: {
    about_html: '',
    lingua_rs_detected_language: null,
    profile_links: [],
    is_following: false,
  },
  post_metrics: postMetrics(rootPost.id, [3, 2, 0, 1]),
  post_election: rootPostElection,
  election_vote: rootPostVote,
  bookmarks: {
    [rootPost.id]: { save: true },
  },
}
export const nativeCommentThreadApiFixtureCases: ApiFixtureCase[] = [
  {
    id: 'native.comments.post-detail.default',
    method: 'GET',
    path: `/api/v1/posts/${rootPost.slug}`,
    route: {
      routeTemplate: '/api/v1/posts/:postIdOrSlug',
      pathParams: { postIdOrSlug: rootPost.slug },
    },
    auth: 'fixture-user',
    status: 200,
    body: postDetailBody,
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    migratedFrom: [predecessorIssue(6573)],
  },
  {
    id: 'native.comments.post-detail.capped-metrics',
    pending: true,
    method: 'GET',
    path: `/api/v1/posts/${rootPost.slug}`,
    route: {
      routeTemplate: '/api/v1/posts/:postIdOrSlug',
      pathParams: { postIdOrSlug: rootPost.slug },
    },
    auth: 'fixture-user',
    status: 200,
    body: {
      ...postDetailBody,
      post_metrics: postMetrics(rootPost.id, [1000, 1000, 1000, 1000], true),
    },
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    migratedFrom: ['backend/services/posts/metrics-batch.mts'],
  },
  {
    id: 'native.comments.descendants.default',
    pending: true,
    method: 'GET',
    path: `/api/v1/posts/${rootPost.id}/descendants`,
    query: { limit: '3' },
    route: {
      routeTemplate: '/api/v1/posts/:idOrSlug/descendants',
      pathParams: { idOrSlug: rootPost.id },
    },
    auth: 'fixture-user',
    status: 200,
    body: {
      results: [
        { __entity_type: 'post', id: topLevelComment.id, ranking: 0, search_vector_ts: null },
        { __entity_type: 'post', id: nestedComment.id, ranking: 0, search_vector_ts: null },
        { __entity_type: 'post', id: anonymousComment.id, ranking: 0, search_vector_ts: null },
      ],
      page_info: {
        has_next_page: false,
        start_cursor: encodeScopedUuidCursor(
          topLevelComment.id,
          `comment-descendants-v2:${rootPost.id}:${rootPost.id}`,
        ),
        end_cursor: null,
      },
      posts: {
        [topLevelComment.id]: topLevelComment,
        [nestedComment.id]: { ...nestedComment, comment_fold_reason: 'muted' },
        [anonymousComment.id]: anonymousComment,
      },
      posts_metrics: {
        [topLevelComment.id]: postMetrics(topLevelComment.id, [1, 1, 0, 1]),
        [nestedComment.id]: postMetrics(nestedComment.id, [0, 0, 0, 1]),
        [anonymousComment.id]: postMetrics(anonymousComment.id, [0, 0, 0, 0]),
      },
      post_elections: {
        [topLevelComment.id]: topLevelCommentElection,
        [nestedComment.id]: nestedCommentElection,
        [anonymousComment.id]: anonymousCommentElection,
      },
      election_votes: {
        [topLevelComment.id]: topLevelCommentVote,
        [nestedComment.id]: nestedCommentVote,
      },
      markdown_to_html: markdownToHtml,
      bookmarks: bookmarkedPosts,
    },
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    migratedFrom: [predecessorIssue(6573)],
  },
  {
    id: 'native.comments.ancestors.permalink',
    pending: true,
    method: 'GET',
    path: `/api/v1/posts/${nestedComment.id}/ancestors`,
    route: {
      routeTemplate: '/api/v1/posts/:idOrSlug/ancestors',
      pathParams: { idOrSlug: nestedComment.id },
    },
    auth: 'fixture-user',
    status: 200,
    body: {
      results: [
        { __entity_type: 'post', id: rootPost.id },
        { __entity_type: 'post', id: topLevelComment.id },
        { __entity_type: 'post', id: nestedComment.id },
      ],
      page_info: pageInfo,
      posts: {
        [rootPost.id]: rootPost,
        [topLevelComment.id]: topLevelComment,
        [nestedComment.id]: { ...nestedComment, comment_fold_reason: 'muted' },
      },
      posts_metrics: {
        [rootPost.id]: postMetrics(rootPost.id, [3, 2, 0, 1]),
        [topLevelComment.id]: postMetrics(topLevelComment.id, [1, 1, 0, 1]),
        [nestedComment.id]: postMetrics(nestedComment.id, [0, 0, 0, 1]),
      },
      communities: {},
      election_votes: {
        [nestedComment.id]: nestedCommentVote,
      },
      markdown_to_html: {
        [rootPost.id]: '<p>Root post markdown</p>',
        [topLevelComment.id]: '<p>Top-level native comment</p>',
        [nestedComment.id]: '<p>Nested reply with votes</p>',
      },
      bookmarks: {
        [topLevelComment.id]: { save: true },
        [nestedComment.id]: { save: true },
      },
    },
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    migratedFrom: [predecessorIssue(6573)],
  },
]
