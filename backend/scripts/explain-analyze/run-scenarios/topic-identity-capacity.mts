import assert from 'node:assert/strict'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { getAdditionalHostnames } from '@services/topics/additional-hostnames'
import { getTopicAliasRecords } from '@services/topics/get-topic-aliases'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { SEEDED_ROWS_BY_RELATION } from '../plan-seeded-rows.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'

const PAGE_LIMIT = 100
const TARGET_ROWS = 121
const HOSTNAMES_PER_TOPIC = 401
const TOPIC_COUNT = 24

type TopicIdentityFixture = {
  topics: string[]
  records: { id: string; topic_id: string; label: string }[]
  targetRecords: { id: string; label: string }[]
}

function topicIdentityFixture(
  start: number,
  kind: 'alias' | 'host',
  rowsPerTopic = TARGET_ROWS,
): TopicIdentityFixture {
  const topics = Array.from({ length: TOPIC_COUNT }, (_, index) => seedUuid(start + index, '04'))
  const records = Array.from({ length: rowsPerTopic * TOPIC_COUNT }, (_, index) => ({
    id: seedUuid(start + index, kind === 'alias' ? 'e3' : '02'),
    topic_id: topics[index % TOPIC_COUNT]!,
    label: `capacity-${kind}-${index.toString().padStart(5, '0')}`,
  }))
  return { topics, records, targetRecords: records.filter(row => row.topic_id === topics[0]) }
}

async function insertFixtureTopics(transaction: TransactionQuery, topics: string[]): Promise<void> {
  await transaction(sql`/* seedTopicIdentityCapacityTopics */
    INSERT INTO topics (id, name, slug, created_via, gemini_embedding_2_content_sha256)
    SELECT id, 'Topic identity capacity ' || id, 'topic-identity-capacity-' || id, 'system',
      decode(repeat('00', 32), 'hex')
    FROM unnest(${topics}::uuid[]) AS input(id)
  `)
}

export async function runTopicAliasCapacityScenario(): Promise<void> {
  const scenario = 'topic-alias-records-at-cap'
  const queryName = 'getTopicAliasRecords'
  const { topics, records, targetRecords } = topicIdentityFixture(7_000_000, 'alias')
  const topicId = topics[0]!
  try {
    await using transaction = await beginTransaction()
    await insertFixtureTopics(transaction, topics)
    await transaction(sql`/* seedTopicAliasCapacity */
      INSERT INTO topic_aliases (id, topic_id, alias)
      SELECT id, topic_id, label
      FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb)
        AS alias(id uuid, topic_id uuid, label text)
    `)
    await transaction('/* analyzeTopicAliasCapacity */ ANALYZE topic_aliases')
    registerScenarioContract(scenario, {
      expectations: [
        {
          kind: 'maxProcessedRows',
          relation: 'topic_aliases',
          captureIndex: 0,
          max: PAGE_LIMIT + 1,
        },
        {
          kind: 'maxProcessedRows',
          relation: 'topic_aliases',
          captureIndex: 1,
          max: TARGET_ROWS - PAGE_LIMIT,
        },
        { kind: 'maxInputRows', nodeType: 'Sort', max: 0 },
      ],
      seededRows: { topic_aliases: (SEEDED_ROWS_BY_RELATION.topic_aliases ?? 0) + records.length },
    })
    await runAndCapture(
      scenario,
      async () => {
        const first = await getTopicAliasRecords(topicId, { limit: PAGE_LIMIT, query: transaction })
        assert.deepEqual(
          first.results.map(row => row.id),
          targetRecords.slice(0, PAGE_LIMIT).map(row => row.id),
        )
        assert.equal(first.hasNextPage, true)
        const after = first.results.at(-1)!.alias
        assert.equal(after, targetRecords[PAGE_LIMIT - 1]!.label)
        const next = await getTopicAliasRecords(topicId, {
          limit: PAGE_LIMIT,
          after,
          query: transaction,
        })
        assert.deepEqual(
          next.results.map(row => row.id),
          targetRecords.slice(PAGE_LIMIT).map(row => row.id),
        )
        assert.equal(next.hasNextPage, false)
      },
      undefined,
      queryName,
      { exactCapturedNames: [queryName, queryName], transaction },
    )
  } finally {
    await write('/* analyzeAfterTopicAliasCapacity */ ANALYZE topic_aliases')
  }
}

export async function runTopicHostnameCapacityScenario(): Promise<void> {
  const scenario = 'topic-additional-hostnames-at-cap'
  const queryName = 'getAdditionalHostnames'
  const { topics, records, targetRecords } = topicIdentityFixture(
    7_010_000,
    'host',
    HOSTNAMES_PER_TOPIC,
  )
  const [primary, ...additional] = targetRecords
  const pageCount = Math.ceil(additional.length / PAGE_LIMIT)
  const topicId = topics[0]!
  try {
    await using transaction = await beginTransaction()
    await insertFixtureTopics(transaction, topics)
    await transaction(sql`/* seedTopicHostnameCapacity */
      INSERT INTO url_hostnames (id, topic_id, hostname)
      SELECT id, topic_id, label || '.example.com'
      FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb)
        AS hostname(id uuid, topic_id uuid, label text)
    `)
    await transaction(sql`/* seedTopicHostnameCapacityPrimary */
      UPDATE topics SET hostname_id = ${primary!.id} WHERE id = ${topicId}
    `)
    await transaction('/* analyzeTopicHostnameCapacity */ ANALYZE topics, url_hostnames')
    registerScenarioContract(scenario, {
      expectations: [
        {
          kind: 'maxProcessedRows',
          relation: 'url_hostnames',
          max: PAGE_LIMIT + 2, // Lookahead plus the excluded primary hostname.
          captureIndex: 0,
        },
        // The cursor is past the primary hostname. Read at most a page plus one lookahead.
        ...Array.from({ length: pageCount - 1 }, (_, index) => ({
          kind: 'maxProcessedRows' as const,
          relation: 'url_hostnames',
          max: Math.min(PAGE_LIMIT + 1, additional.length - (index + 1) * PAGE_LIMIT),
          captureIndex: index + 1,
          maxByPlanCacheMode: { force_generic_plan: PAGE_LIMIT + 1 },
        })),
      ],
      seededRows: { url_hostnames: (SEEDED_ROWS_BY_RELATION.url_hostnames ?? 0) + records.length },
    })
    await runAndCapture(
      scenario,
      async () => {
        let after: { id: string } | undefined
        for (let offset = 0; offset < additional.length; offset += PAGE_LIMIT) {
          const page = await getAdditionalHostnames(topicId, {
            limit: PAGE_LIMIT,
            after,
            query: transaction,
          })
          assert.deepEqual(
            page.results.map(row => row.hostname_id),
            additional.slice(offset, offset + PAGE_LIMIT).map(row => row.id),
          )
          assert.equal(page.hasNextPage, offset + PAGE_LIMIT < additional.length)
          after = { id: page.results.at(-1)!.hostname_id }
        }
      },
      undefined,
      queryName,
      { exactCapturedNames: Array.from({ length: pageCount }, () => queryName), transaction },
    )
  } finally {
    await write('/* analyzeAfterTopicHostnameCapacity */ ANALYZE topics, url_hostnames')
  }
}
