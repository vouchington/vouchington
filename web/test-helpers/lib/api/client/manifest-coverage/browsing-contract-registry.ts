import type { ManifestEndpoint } from './endpoint-registry'

const topic = { method: 'GET', path: '/api/v1/topics/test-topic' } as const

const limitedPost = {
  method: 'POST',
  path: '/api/v1/posts',
  requestHeaders: { 'Idempotency-Key': '70000000-0000-7000-8000-000000005641' },
  requestBody: {
    post_type: 'discussion',
    title: 'Travel plans',
    markdown: 'Where should we go? #travel',
    is_anonymous: false,
  },
} satisfies ManifestEndpoint

export const browsingContractEndpointRegistry = {
  'native.posts.create.cooldown': limitedPost,
  'native.posts.create.quota': limitedPost,
  'native.topics.hierarchy': topic,
  'native.topics.hierarchy.parents': { ...topic, query: { parents_after: 'parent+/=' } },
  'native.topics.hierarchy.children': { ...topic, query: { children_after: 'child+/=' } },
  'native.my.experience-subjects': { method: 'GET', path: '/api/v1/my/experience-subjects' },
  'native.my.financial-profile.self': { method: 'GET', path: '/api/v1/my/financial-profile' },
  'native.my.financial-profile.member': {
    method: 'GET',
    path: '/api/v1/my/financial-profile',
    query: { subject_individual_id: '70000000-0000-7000-8000-000000005611' },
  },
  'native.topics.relation-previews': {
    method: 'GET',
    path: '/api/v1/topics/topic-3/relation-previews',
  },
  'native.topics.search.experience': {
    method: 'GET',
    path: '/api/v1/topics',
    query: { q: 'card' },
  },
  'native.posts.experience.create': {
    method: 'POST',
    path: '/api/v1/posts',
    requestHeaders: { 'Idempotency-Key': '70000000-0000-7000-8000-000000005615' },
    requestBody: {
      post_type: 'experience',
      title: 'Card application',
      markdown: 'The application was approved.',
      is_anonymous: false,
      subject_individual_id: '70000000-0000-7000-8000-000000005611',
      experience_template_key: 'credit_card',
      structured_data: {
        topic_ids: ['70000000-0000-7000-8000-000000005614'],
        attempt: 'apply',
        result: 'approved',
        application_date: '2026-11-12',
        currency: 'usd',
        credit_score_range: '740-799',
      },
    },
  },
  'native.my.financial-profile.update': {
    method: 'PUT',
    path: '/api/v1/my/financial-profile',
    query: { experience_post_id: '70000000-0000-7000-8000-000000005613' },
    requestBody: { credit_score_range: '740-799' },
  },
  'native.my.experience-profile-records.save': {
    method: 'PUT',
    path: '/api/v1/my/experience-profile-records/70000000-0000-7000-8000-000000005613',
    requestBody: {},
  },
  'native.search.combined': { method: 'GET', path: '/api/v1/search', query: { q: 'typed' } },
  'native.topics.experiences.list': {
    method: 'GET',
    path: '/api/v1/posts',
    query: {
      experience_topic: 'fixture-rewards-card',
      limit: '25',
      post_types: 'experience',
      sort: 'new',
      time_range: 'all',
    },
  },
  'native.topics.experiences.summary': {
    method: 'GET',
    path: '/api/v1/topics/fixture-rewards-card/experience-summary',
  },
  'native.posts.hacker-news.filtered': {
    method: 'GET',
    path: '/api/v1/posts',
    query: {
      has_hacker_news_references: 'true',
      limit: '25',
      post_types: 'review',
      time_range: '1y',
    },
  },
  'native.communities.modlog.posts': {
    method: 'GET',
    path: '/api/v1/communities/test-community/modlog',
  },
  'native.communities.automod-feedback.create.not-applied': {
    method: 'POST',
    path: '/api/v1/communities/test-community/automod/recent-actions/feedback',
    requestBody: {
      source_key: 'agent_moderation:70000000-0000-7000-8000-000000009845',
      outcome: 'false_positive',
      action: 'reinstate',
    },
  },
  'native.posts.experience-referral': {
    method: 'GET',
    path: '/api/v1/posts/experience-with-referral',
  },
  'native.posts.review-editable-experiences': {
    method: 'GET',
    path: '/api/v1/posts/70000000-0000-7000-8000-000000005605',
  },
  'native.posts.review-update-experiences': {
    method: 'PATCH',
    path: '/api/v1/posts/70000000-0000-7000-8000-000000005605',
    requestBody: { markdown: 'Here is how my application went.', review_experience_ids: [] },
  },
  'native.posts.review-linked-experiences': {
    method: 'GET',
    path: '/api/v1/posts/review-with-linked-experiences',
  },
  'native.posts.author-review.ratings': {
    method: 'GET',
    path: '/api/v1/posts/two-topic-review',
  },
  'native.posts.author-community-review.automod-held': {
    method: 'GET',
    path: '/api/v1/posts/waiting-community-post',
  },
  'native.posts.author-community-review.pending-approval': {
    method: 'GET',
    path: '/api/v1/posts/waiting-community-post',
  },
  'native.posts.author-community-review.community-rejected': {
    method: 'GET',
    path: '/api/v1/posts/rejected-community-post',
  },
  'native.posts.moderator-removed-community-post': {
    method: 'GET',
    path: '/api/v1/posts/removed-community-post',
  },
  'native.posts.hacker-news.detail': { method: 'GET', path: '/api/v1/posts/comment-root' },
  'native.rss-feed-items.hacker-news.list': {
    method: 'GET',
    path: '/api/v1/rss-feed-items',
    query: { limit: '20' },
  },
  'native.rss-feed-items.hacker-news.detail': {
    method: 'GET',
    path: '/api/v1/rss-feed-items/00000000-0000-7000-8000-000000007886',
  },
  'native.podcast-episodes.hacker-news.list': {
    method: 'GET',
    path: '/api/v1/feeds/rss_feed_items/any',
    query: { limit: '20', media_type: 'audio' },
  },
  'native.posts.time-range.explicit-week': {
    method: 'GET',
    path: '/api/v1/posts',
    query: { limit: '25', sort: 'new', time_range: '1w' },
  },
  'native.posts.time-range.all': {
    method: 'GET',
    path: '/api/v1/posts',
    query: { limit: '25', sort: 'new', time_range: 'all' },
  },
  'native.comments.descendants.short-continuation': {
    method: 'GET',
    path: '/api/v1/posts/70000000-0000-7000-8000-000000005430/descendants',
    query: { limit: '3' },
  },
  'native.comments.descendants.empty-continuation': {
    method: 'GET',
    path: '/api/v1/posts/70000000-0000-7000-8000-000000005430/descendants',
    query: {
      after:
        'eyJpZCI6IjcwMDAwMDAwLTAwMDAtNzAwMC04MDAwLTAwMDAwMDAwNTQzMyIsInNjb3BlIjoiY29tbWVudC1kZXNjZW5kYW50cy12Mjo3MDAwMDAwMC0wMDAwLTcwMDAtODAwMC0wMDAwMDAwMDU0MzA6NzAwMDAwMDAtMDAwMC03MDAwLTgwMDAtMDAwMDAwMDA1NDMwIn0',
      limit: '1',
    },
  },
  'native.comments.descendants.after-filtered-head': {
    method: 'GET',
    path: '/api/v1/posts/70000000-0000-7000-8000-000000005430/descendants',
    query: {
      after:
        'eyJpZCI6IjcwMDAwMDAwLTAwMDAtNzAwMC04MDAwLTAwMDAwMDAwNTQzNSIsInNjb3BlIjoiY29tbWVudC1kZXNjZW5kYW50cy12Mjo3MDAwMDAwMC0wMDAwLTcwMDAtODAwMC0wMDAwMDAwMDU0MzA6NzAwMDAwMDAtMDAwMC03MDAwLTgwMDAtMDAwMDAwMDA1NDMwIn0',
      limit: '3',
    },
  },
  'native.comments.descendants.expand-preview-child': {
    method: 'GET',
    path: '/api/v1/posts/70000000-0000-7000-8000-000000005434/descendants',
    query: { limit: '3' },
  },
} satisfies Record<string, ManifestEndpoint>
