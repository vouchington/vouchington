import { timestamp } from './data.mts'
import { author as baseAuthor } from './native-comment-thread-posts.mts'
import type { ApiFixtureCase } from './types.mts'

const fixtureId = (suffix: number) => `70000000-0000-7000-8000-${String(suffix).padStart(12, '0')}`

const topicId = fixtureId(1101)
const topicSlug = 'fixture-rewards-card'
const author = { ...baseAuthor, use_display_name_from: 'username', display_account: null }

/** One report per way a row on a topic's Experiences page can show its outcome and date. */
const reports = [
  {
    id: fixtureId(1111),
    title: 'Approved in branch',
    template: 'credit_card',
    language: 'en',
    facts: {
      outcome: 'approved',
      outcome_text: null,
      occurred_on: '2026-06-15',
      occurred_precision: 'day',
    },
    structuredData: {
      currency: 'usd',
      topic_ids: [topicId],
      result: 'approved',
      application_date: '2026-06-15',
      occurred_precision: 'day',
    },
  },
  {
    id: fixtureId(1112),
    title: 'Refusée sans explication',
    template: 'credit_card',
    language: 'fr',
    facts: {
      outcome: 'denied',
      outcome_text: null,
      occurred_on: '2026-05-01',
      occurred_precision: 'month',
    },
    structuredData: {
      currency: 'usd',
      topic_ids: [topicId],
      result: 'denied',
      application_date: '2026-05-01',
      occurred_precision: 'month',
    },
  },
  {
    id: fixtureId(1113),
    title: 'A credit in my own words',
    template: null,
    language: 'en',
    facts: {
      outcome: null,
      outcome_text: 'Received the credit',
      occurred_on: '2026-04-20',
      occurred_precision: 'day',
    },
    structuredData: {
      topic_ids: [topicId],
      outcome_text: 'Received the credit',
      application_date: '2026-04-20',
      occurred_precision: 'day',
    },
  },
  {
    id: fixtureId(1114),
    title: 'Still waiting for an answer',
    template: 'credit_card',
    language: null,
    facts: { outcome: 'pending', outcome_text: null, occurred_on: null, occurred_precision: null },
    structuredData: { currency: 'usd', topic_ids: [topicId], result: 'pending' },
  },
]

function toPost(report: (typeof reports)[number]) {
  return {
    __entity_type: 'post',
    id: report.id,
    post_type: 'experience',
    title: report.title,
    markdown: '',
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
    slug: `experience-${report.id.slice(-4)}`,
    review_topic_ratings: null,
    post_related_topics: [],
    post_hashtags: [],
    post_explicit_categories: [],
    images: [],
    community_id: null,
    experience_template_key: report.template,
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
    lingua_rs_detected_language: report.language,
    url_id: null,
    locked_at: null,
    locked_by_id: null,
    clearance_reason: null,
    proof_verified: false,
    structured_data: report.structuredData,
  }
}

const byId = <T,>(value: (report: (typeof reports)[number]) => T) =>
  Object.fromEntries(reports.map(report => [report.id, value(report)]))

/** The list and outcome summary of a topic's Experiences page (vouchington-clients#1101). */
export const nativeTopicExperienceApiFixtureCases: ApiFixtureCase[] = [
  {
    id: 'native.topics.experiences.list',
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    auth: 'none',
    method: 'GET',
    path: '/api/v1/posts',
    query: {
      experience_topic: topicSlug,
      limit: '25',
      post_types: 'experience',
      sort: 'new',
      time_range: 'all',
    },
    route: { routeTemplate: '/api/v1/posts' },
    status: 200,
    body: {
      // Newest first, as `sort=new` returns them.
      results: reports
        .map(({ id }) => ({ __entity_type: 'post', id, post_type: 'experience' }))
        .toReversed(),
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
      posts: byId(toPost),
      communities: {},
      post_experience_facts: byId(report => report.facts),
      post_hacker_news_references: {},
      post_elections: byId(({ id }) => ({
        __entity_type: 'post_election',
        id,
        votes_score_net: 0,
        votes_count_up: 0,
        votes_count_down: 0,
      })),
      markdown_to_html: {},
      posts_metrics: byId(({ id }) => ({
        __entity_type: 'post_metrics',
        id,
        count: { descendants: 0, children: 0 },
        updated_at: timestamp,
        bookmarks: { follow: 0, save: 0 },
        count_capped: { descendants: false, children: false },
        bookmarks_capped: { follow: false, save: false },
      })),
    },
    migratedFrom: ['backend/api/v1/posts/__tests__/posts.native-experience-wire.test.mts'],
  },
  {
    // The pending report above is not counted.
    id: 'native.topics.experiences.summary',
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    auth: 'none',
    method: 'GET',
    path: `/api/v1/topics/${topicSlug}/experience-summary`,
    route: {
      routeTemplate: '/api/v1/topics/:idOrSlug/experience-summary',
      pathParams: { idOrSlug: topicSlug },
    },
    status: 200,
    body: {
      experience_summary: { outcome_counts: { approved: 1, denied: 1 }, free_form_count: 1 },
    },
    migratedFrom: ['backend/api/v1/topics/__tests__/topic.experience-summary.test.mts'],
  },
]
