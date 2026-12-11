import { beginTransaction, read, type TransactionQuery } from '@data-stores/psql'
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

const VERTICAL_INDEXES = [
  'posts__default_experience_template_key_id_idx',
  'idx_posts__experience_template_key',
] as const

const RESULT_HOT_INDEX = 'idx_posts__experience_result__positive__id'
const CREDIT_HOT_INDEX = 'idx_posts__experience_credit_score_range__positive__id'

type ExperienceSort = 'new' | 'best' | 'hot'

async function filterIndexLeaves(indexName: string): Promise<readonly string[]> {
  const { rows } = await read<{ index_name: string }>(
    `/* experienceFilterIndexLeaves */
     SELECT index_class.relname AS index_name
     FROM pg_partition_tree($1::regclass) tree
     JOIN pg_class index_class ON index_class.oid = tree.relid
     WHERE tree.isleaf`,
    [indexName],
  )
  if (rows.length === 0) throw new Error(`${indexName} has no partition leaves`)
  return rows.map(row => row.index_name)
}

export async function runExperienceSearchScenarios(): Promise<void> {
  const resultHotIndexes = await filterIndexLeaves(RESULT_HOT_INDEX)
  const creditHotIndexes = await filterIndexLeaves(CREDIT_HOT_INDEX)
  await using transaction = await beginTransaction()
  await seedSelectiveExperienceMatches(seedUser.id, transaction)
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
    resultHotIndexes,
  )
  await capture(
    transaction,
    'search-experiences-credit-new',
    'new',
    { experience_credit_score_range: '300-579' },
    SELECTIVE_POST_MAX,
    await filterIndexLeaves('idx_posts__structured_data__credit_score_range__id'),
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
    creditHotIndexes,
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
