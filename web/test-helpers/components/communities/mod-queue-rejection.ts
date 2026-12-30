import type { CommunityModerationReport, CommunityPostsResponseBody } from '@/types/api-responses'

export function makePost(
  id: string,
  title: string,
  reviewVersion: string,
): CommunityPostsResponseBody['posts'][string] {
  return {
    id,
    title,
    markdown: 'Please review this.',
    created_at: '2026-05-31T00:00:00.000Z',
    review_version: reviewVersion,
  } as CommunityPostsResponseBody['posts'][string]
}

export function makeReport(label: string, reviewVersion: string): CommunityModerationReport {
  return {
    id: 'report-1',
    entity_type: 'post',
    entity_id: 'changed-1',
    target_label: label,
    target_content: null,
    target_path: '/discussion/reported-post',
    target_pending_community_review: true,
    target_review_version: reviewVersion,
    reason: 'spam',
    status: 'pending',
    report_count: 1,
    created_at: '2026-05-31T00:00:00.000Z',
  } as CommunityModerationReport
}

export function postsPage(posts: CommunityPostsResponseBody['posts'][string][]) {
  return {
    results: posts.map(post => ({ __entity_type: 'post' as const, id: post.id })),
    page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    posts: Object.fromEntries(posts.map(post => [post.id, post])),
    posts_metrics: {},
  } satisfies CommunityPostsResponseBody
}
