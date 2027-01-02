export const basePost = {
  id: 'post-1',
  title: 'Test Review',
  slug: 'test-review',
  post_type: 'review' as const,
  markdown: 'content',
  privacy: 'public' as const,
  broadcast: 'everyone' as const,
  is_anonymous: false,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  created_by: { id: 'u1', username: 'user1' },
  created_by_id: 'u1',
  post_related_topics: [],
  review_topic_ratings: [],
  images: [],
}

export const basePostResponse = {
  post: basePost,
  post_metrics: {
    __entity_type: 'post_metrics',
    id: 'post-1',
    count: { descendants: 1000, children: 0 },
    bookmarks: { follow: 0, save: 0 },
    count_capped: { descendants: false, children: false },
    bookmarks_capped: { follow: false, save: false },
    updated_at: '2026-01-01T00:00:00.000Z',
  },
  post_election: null,
  election_vote: null,
  author_aside: null,
  html: '<p>content</p>',
  bookmarks: {},
}

export const emptyDescendants = {
  results: [],
  page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
  posts: {},
  posts_metrics: {},
}
