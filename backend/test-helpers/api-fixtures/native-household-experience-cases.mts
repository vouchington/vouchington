import type { UserFinancialProfile } from '@voucha/types/entities/experience'
import { pageInfo, topic } from './data.mts'
import { completeNativePost } from './native-post-data.mts'
import { listTopic, topicMetricsFor } from './topic-metrics-data.mts'
import type { ApiFixtureCase } from './types.mts'

const memberId = '70000000-0000-7000-8000-000000005611'
const postId = '70000000-0000-7000-8000-000000005613'
const topicId = '70000000-0000-7000-8000-000000005614'
const memberProfile = {
  individual_id: memberId,
  currency: 'usd',
  credit_score_range: '670-739',
  stated_income_range: {
    minimum: { amount: 7_500_000, currency: 'usd' },
    maximum: { amount: 10_000_000, currency: 'usd' },
  },
  total_credit_limit: { amount: 2_500_000, currency: 'usd' },
  years_of_credit_history: 10,
  hard_inquiries_12m: 3,
  cards_opened_24m: 2,
  updated_at: '2026-11-01T00:00:00Z',
} satisfies Omit<UserFinancialProfile, 'updated_at'> & { updated_at: string }
const card = {
  __entity_type: 'topic',
  id: topicId,
  name: 'Fixture Rewards Card',
  slug: 'fixture-rewards-card-member',
  topic_type: 'card',
}
const report = {
  post_type: 'experience',
  title: 'Card application',
  markdown: 'The application was approved.',
  is_anonymous: false,
  experience_template_key: 'credit_card',
  structured_data: {
    topic_ids: [topicId],
    attempt: 'apply',
    result: 'approved',
    application_date: '2026-11-12',
    currency: 'usd',
    credit_score_range: '740-799',
  },
}
const common = {
  auth: 'fixture-user',
  consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
  status: 200,
  migratedFrom: ['backend/api/v1/posts/__tests__/posts.experience-subjects.test.mts'],
} satisfies Partial<ApiFixtureCase>

export const householdExperienceCases: ApiFixtureCase[] = [
  {
    ...common,
    id: 'native.my.experience-subjects',
    method: 'GET',
    path: '/api/v1/my/experience-subjects',
    route: { routeTemplate: '/api/v1/my/experience-subjects' },
    body: {
      results: [
        { individual_id: memberId, name: 'Alex', awaiting_financial_access: false },
        {
          individual_id: '70000000-0000-7000-8000-000000005612',
          name: 'Sam',
          awaiting_financial_access: true,
        },
      ],
      page_info: pageInfo,
    },
  },
  {
    ...common,
    id: 'native.my.financial-profile.self',
    method: 'GET',
    path: '/api/v1/my/financial-profile',
    route: { routeTemplate: '/api/v1/my/financial-profile' },
    body: { financial_profile: null },
  },
  {
    ...common,
    id: 'native.my.financial-profile.member',
    method: 'GET',
    path: '/api/v1/my/financial-profile',
    route: { routeTemplate: '/api/v1/my/financial-profile' },
    query: { subject_individual_id: memberId },
    body: { financial_profile: memberProfile },
  },
  {
    ...common,
    id: 'native.topics.search.experience',
    method: 'GET',
    path: '/api/v1/topics',
    route: { routeTemplate: '/api/v1/topics' },
    query: { q: 'card' },
    body: {
      results: [card],
      page_info: pageInfo,
      topics: {
        [topicId]: {
          ...listTopic(topic),
          ...card,
          experience_template_key: report.experience_template_key,
          logo_image_placement: null,
          hero_image_placement: null,
        },
      },
      topics_metrics: { [topicId]: topicMetricsFor(topicId) },
      topic_elections: {},
      election_votes: {},
      counts_are_minimum: true,
      markdown_to_html: {},
      bookmarks: {},
    },
    migratedFrom: ['backend/api/v1/topics/topics.mts'],
  },
  {
    ...common,
    id: 'native.posts.experience.create',
    method: 'POST',
    path: '/api/v1/posts',
    route: { routeTemplate: '/api/v1/posts' },
    backendResponseContractKey: 'POST:/api/v1/posts#experience',
    requestHeaders: { 'Idempotency-Key': '70000000-0000-7000-8000-000000005615' },
    requestBody: { ...report, subject_individual_id: memberId },
    status: 201,
    body: {
      post: completeNativePost({
        ...report,
        structured_data: { ...report.structured_data, occurred_precision: 'day' },
        id: postId,
        created_at: '2026-11-12T12:00:00Z',
        updated_at: '2026-11-12T12:00:00Z',
        slug: null,
      }),
    },
  },
  {
    ...common,
    id: 'native.my.financial-profile.update',
    method: 'PUT',
    path: '/api/v1/my/financial-profile',
    route: { routeTemplate: '/api/v1/my/financial-profile' },
    query: { experience_post_id: postId },
    requestBody: { credit_score_range: report.structured_data.credit_score_range },
    body: {
      financial_profile: {
        ...memberProfile,
        credit_score_range: report.structured_data.credit_score_range,
        updated_at: '2026-11-12T12:00:01Z',
      },
    },
  },
  {
    ...common,
    id: 'native.my.experience-profile-records.save',
    method: 'PUT',
    path: `/api/v1/my/experience-profile-records/${postId}`,
    route: {
      routeTemplate: '/api/v1/my/experience-profile-records/:postId',
      pathParams: { postId },
    },
    requestBody: {},
    body: {},
    migratedFrom: ['backend/api/v1/posts/__tests__/posts.experience-profile-records.test.mts'],
  },
]
