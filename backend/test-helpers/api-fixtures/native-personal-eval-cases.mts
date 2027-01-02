import type { ApiFixtureCase } from './types.mts'
import { nativeJsonHeaders } from './native-session-mcp-cases.mts'

const common = {
  auth: 'fixture-user',
  status: 200,
  consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
  pending: true,
} satisfies Partial<ApiFixtureCase>
const community = {
  ...common,
  path: '/api/v1/communities/test-community/personal-evals',
  route: {
    routeTemplate: '/api/v1/communities/:idOrSlug/personal-evals',
    pathParams: { idOrSlug: 'test-community' },
  },
  migratedFrom: ['backend/api/v1/communities/personal-evals.mts'],
}
const account = {
  ...common,
  path: '/api/v1/my/eval-provider-keys',
  migratedFrom: ['backend/api/v1/my/eval-provider-keys.mts'],
}
const key = {
  id: '00000000-0000-7000-8000-000000009101',
  provider: 'openai',
  last_four: 'demo',
}
const suite = {
  id: '00000000-0000-7000-8000-000000009102',
  prompt_id: '00000000-0000-7000-8000-000000009103',
  classifier_slug: 'community-moderation',
  created_at: '2026-02-01T10:00:00.000Z',
  provider: key.provider,
  production: 'gpt-6-luna',
  preview: 'Mentions train travel · The train leaves at nine.',
  source_visibilities: ['custom'],
}
const run = {
  id: '00000000-0000-7000-8000-000000009104',
  set_id: suite.id,
  classifier_slug: suite.classifier_slug,
  created_at: '2026-11-01T10:00:00.000Z',
  model: suite.production,
  status: 'completed',
  passed: 1,
  failed: 0,
  errors: 0,
}
const options = {
  keys: [key],
  models: { openai: 'gpt-6-luna', gemini: 'gemini-decision-2', openrouter: 'Prompt model' },
  runs: [run],
  sets: [suite],
  next_cursor: suite.id,
}

const sample = {
  id: '00000000-0000-7000-8000-000000009107',
  priority: 'medium',
  required: true,
  expected_labels: ['a'],
  source_visibility: 'custom',
  pilot_available: true,
  skip_reason: null,
  source_deleted_at: null,
  input_snapshot: { title: '', body: 'The train leaves at nine.' },
  candidate_snapshot: [
    { key: 'a', title: '', body: 'Mentions train travel', ruleQuestion: 'breaks' },
  ],
}

export const personalEvalCases: ApiFixtureCase[] = [
  {
    ...community,
    id: 'native.personal-evals.options',
    method: 'GET',
    body: options,
  },
  {
    ...community,
    id: 'native.personal-evals.older',
    method: 'GET',
    query: { before: suite.id },
    body: {
      ...options,
      sets: [{ ...suite, id: '00000000-0000-7000-8000-000000009099', preview: null }],
      next_cursor: null,
    },
  },
  {
    ...common,
    id: 'native.personal-evals.cases',
    method: 'GET',
    path: `/api/v1/evals/${suite.id}/cases`,
    route: { routeTemplate: '/api/v1/evals/:setId/cases', pathParams: { setId: suite.id } },
    migratedFrom: ['backend/api/v1/evals.mts'],
    body: {
      results: [
        sample,
        {
          ...sample,
          id: '00000000-0000-7000-8000-000000009106',
          skip_reason: 'rule_action_changed',
        },
        {
          ...sample,
          id: '00000000-0000-7000-8000-000000009105',
          source_visibility: 'public',
          skip_reason: 'source_deleted',
          source_deleted_at: '2026-06-01T10:00:00.000Z',
          input_snapshot: { title: '[source deleted]', body: '[source deleted]' },
          candidate_snapshot: [],
        },
      ],
      page_info: { has_next_page: false, start_cursor: sample.id, end_cursor: null },
    },
  },
  {
    ...community,
    id: 'native.personal-evals.save-key',
    method: 'PUT',
    requestHeaders: nativeJsonHeaders,
    requestBody: { provider: key.provider, api_key: 'fixture-only-demo' },
    body: { key },
  },
  {
    ...community,
    id: 'native.personal-evals.create-suite',
    method: 'POST',
    path: `${community.path}/suites`,
    route: { ...community.route, routeTemplate: `${community.route.routeTemplate}/suites` },
    requestHeaders: nativeJsonHeaders,
    requestBody: {
      rule: 'Mentions train travel',
      text: 'The train leaves at nine.',
      matches: true,
      automod_action: 'record_only',
    },
    body: { id: suite.id },
  },
  {
    ...community,
    id: 'native.personal-evals.run',
    method: 'POST',
    requestHeaders: nativeJsonHeaders,
    requestBody: { set_id: suite.id, key_id: key.id },
    body: { id: run.id },
  },
  {
    ...account,
    id: 'native.personal-evals.my-keys',
    method: 'GET',
    route: { routeTemplate: account.path },
    body: { results: [key] },
  },
  {
    ...account,
    id: 'native.personal-evals.remove-key',
    method: 'DELETE',
    path: `${account.path}/${key.id}`,
    route: { routeTemplate: `${account.path}/:keyId`, pathParams: { keyId: key.id } },
    body: { removed: true },
  },
]
