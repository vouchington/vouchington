import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import {
  seedSelectiveExperienceMatches,
  SELECTIVE_IN_WINDOW_COUNT,
  SELECTIVE_OUT_OF_WINDOW_COUNT,
  SELECTIVE_TOPIC_ID,
} from '../seed-data/experience-search-selective.mts'
import { registerScenarioContract, type PlanExpectation } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { getPostIds } from '../run-services.mts'

const PAGE_LIMIT = 21
const JOIN_SLACK = 8
/**
 * The selective seed is smaller than the page, so the read is those in-window
 * matches plus join slack, not a walk of the other experiences.
 */
const SELECTIVE_POST_MAX = Math.min(SELECTIVE_IN_WINDOW_COUNT, PAGE_LIMIT + 1) * JOIN_SLACK
/** Topic links include the older matches. The post time bound drops those. */
const SELECTIVE_TOPIC_MAX = (SELECTIVE_IN_WINDOW_COUNT + SELECTIVE_OUT_OF_WINDOW_COUNT) * JOIN_SLACK

const SEARCH_WINDOW_MINUTES = 30 * 24 * 60
const CREDIT_MATCH_STRIDE = 15
/**
 * Seeded posts are one minute apart. An experience is every third post and one
 * credit bracket is every fifth, so one bracket is every 15th post. Hot reads
 * that whole 30-day slice, then one id lookup per survivor. Best stops near
 * the page. The bound is the larger of those reads.
 */
const CREDIT_IN_WINDOW = SEARCH_WINDOW_MINUTES / CREDIT_MATCH_STRIDE
const CREDIT_POST_MAX = Math.max(CREDIT_IN_WINDOW * 2, (PAGE_LIMIT + 1) * JOIN_SLACK)

const VERTICAL_INDEXES = ['idx_experiences__template_key__post_id'] as const
const RESULT_INDEXES = ['idx_experiences__outcome__post_id'] as const
const CREDIT_INDEXES = ['idx_financial_experiences__credit_score_range__post_id'] as const
const CREDIT_NEW_INDEXES = [...CREDIT_INDEXES, 'pk_financial_experiences'] as const
// In newest-first order, a primary-key scan can stop after the page. Every fifth
// financial fixture matches the bracket. Allow another page of join-filter slack.
const CREDIT_NEW_FINANCIAL_MAX = (PAGE_LIMIT + 1) * 5 * 2

type ExperienceSort = 'new' | 'best' | 'hot'

export async function runExperienceSearchScenarios(): Promise<void> {
  await using transaction = await beginTransaction()
  await seedSelectiveExperienceMatches(seedUser.id, transaction)
  await analyzeFinancialExperienceFixture(transaction)
  await capture(
    transaction,
    'search-experiences-filtered-page',
    'new',
    { experience_template_key: 'bank_account' },
    SELECTIVE_POST_MAX,
    VERTICAL_INDEXES,
  )
  await capture(transaction, 'search-experiences-vertical-best', 'best', {
    experience_template_key: 'bank_account',
  })
  await capture(transaction, 'search-experiences-vertical-hot', 'hot', {
    experience_template_key: 'bank_account',
  })
  await capture(transaction, 'search-experiences-result-new', 'new', {
    experience_result: 'pending',
  })
  await capture(transaction, 'search-experiences-result-best', 'best', {
    experience_result: 'pending',
  })
  await capture(
    transaction,
    'search-experiences-result-hot',
    'hot',
    { experience_result: 'pending' },
    SELECTIVE_POST_MAX,
    RESULT_INDEXES,
  )
  await capture(
    transaction,
    'search-experiences-credit-new',
    'new',
    { experience_credit_score_range: '300-579' },
    SELECTIVE_POST_MAX,
    CREDIT_NEW_INDEXES,
  )
  await capture(
    transaction,
    'search-experiences-credit-best',
    'best',
    { experience_credit_score_range: '300-579' },
    CREDIT_POST_MAX,
  )
  await capture(
    transaction,
    'search-experiences-credit-hot',
    'hot',
    { experience_credit_score_range: '300-579' },
    CREDIT_POST_MAX,
    CREDIT_INDEXES,
  )
  await capture(transaction, 'search-experiences-topic-new', 'new', {
    experience_topic_ids: [SELECTIVE_TOPIC_ID],
  })
  await capture(transaction, 'search-experiences-topic-best', 'best', {
    experience_topic_ids: [SELECTIVE_TOPIC_ID],
  })
  await capture(transaction, 'search-experiences-topic-hot', 'hot', {
    experience_topic_ids: [SELECTIVE_TOPIC_ID],
  })
}

async function analyzeFinancialExperienceFixture(transaction: TransactionQuery): Promise<void> {
  // Sample every financial row in the scaled test fixture so plan comparisons are repeatable.
  await transaction(
    '/* analyzeFinancialExperienceFixture */ SET LOCAL default_statistics_target = 200',
  )
  await transaction('/* analyzeFinancialExperienceFixture */ ANALYZE financial_experiences')
}

async function capture(
  transaction: TransactionQuery,
  scenario: string,
  sort: ExperienceSort,
  filters: {
    experience_template_key?: string
    experience_result?: string
    experience_credit_score_range?: string
    experience_topic_ids?: string[]
  },
  maxPosts = SELECTIVE_POST_MAX,
  indexes?: readonly string[],
): Promise<void> {
  const expectations: PlanExpectation[] = [
    { kind: 'maxProcessedRows', relation: 'posts', max: maxPosts },
  ]
  if (indexes) expectations.push({ kind: 'usesIndexes', indexes, anyOf: true })
  if (sort === 'new' && filters.experience_credit_score_range)
    expectations.push({
      kind: 'maxProcessedRows',
      relation: 'financial_experiences',
      max: CREDIT_NEW_FINANCIAL_MAX,
    })
  if (filters.experience_topic_ids)
    expectations.push({
      kind: 'maxProcessedRows',
      relation: 'post_experience_topics',
      max: SELECTIVE_TOPIC_MAX,
    })
  registerScenarioContract(scenario, {
    allowEmptyResult: false,
    expectations,
    crossPartition: {
      posts:
        'A selective experience filter reads the 30-day id window, which can span id partitions.',
    },
  })
  await runAndCapture(
    scenario,
    () =>
      getPostIds(
        undefined,
        { post_types: ['experience'], sort, limit: PAGE_LIMIT, ...filters },
        { query: transaction },
      ),
    undefined,
    undefined,
    { transaction },
  )
}
