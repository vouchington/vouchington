import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import { getTopicsByReferenceBatch } from '@services/topics/resolve-references'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'

type FixtureTopic = {
  id: string
  slug: string
  name: string
}

export async function runTopicReferenceCapacityScenario(): Promise<void> {
  const limit = 500 // Topic import default and ceiling in services/user-import-export/config.mts.
  const cohort = `topic-resolver-${randomUUID()}`
  const ownedPattern = `${cohort}-%`
  try {
    await captureTopicReferences(cohort, limit)
  } finally {
    const { rows } = await write<{ id: string }>(sql`/* cleanupExplainTopicReferenceAliases */
      DELETE FROM topic_aliases WHERE alias LIKE ${ownedPattern} RETURNING id`)
    await write(sql`/* cleanupExplainTopicReferenceReconciliations */
      DELETE FROM topic_alias_category_mapping_reconciliations WHERE topic_alias_id = ANY(${rows.map(row => row.id)}::uuid[])`)
    await write(sql`/* cleanupExplainTopicReferenceCatalog */
      DELETE FROM topics WHERE slug LIKE ${ownedPattern}`)
  }
}

async function captureTopicReferences(cohort: string, limit: number): Promise<void> {
  const background = 12_000
  const caseKinds = 5 // slug, name, alias, merged-source slug, missing
  assert.equal(limit % caseKinds, 0)
  const casesPerKind = limit / caseKinds
  const { rows: topics } = await write<FixtureTopic>(sql`/* seedExplainTopicReferenceCatalog */
    INSERT INTO topics (name, slug, created_via, bedrock_nova_multimodal_v1_content_sha256)
    SELECT ${cohort} || ' catalog ' || entry.n, ${cohort} || '-slug-' || entry.n,
      'system', decode(repeat('00', 32), 'hex')
    FROM generate_series(0, ${background + limit - 1}::int) entry(n)
    RETURNING id, name, slug`)
  const bySlug = new Map(topics.map(topic => [topic.slug, topic]))
  const topicsForInputs = Array.from({ length: limit }, (_, index) =>
    bySlug.get(`${cohort}-slug-${index}`)!,
  )
  assert.ok(topicsForInputs.every(Boolean))
  const targetIds = new Set(topicsForInputs.map(topic => topic.id))
  const backgroundIds = topics.filter(topic => !targetIds.has(topic.id)).map(topic => topic.id)
  const merges = topicsForInputs.flatMap((topic, index) =>
    index % caseKinds === 3 ? [{ source: `${cohort}-merged-${index}`, destination: topic.id }] : [],
  )
  await write(sql`/* seedExplainTopicReferenceAliases */
    INSERT INTO topic_aliases (alias, topic_id)
    SELECT ${cohort} || '-alias-' || (entry.ordinal - 1), entry.topic_id
    FROM unnest(${topicsForInputs.map(topic => topic.id)}::uuid[]) WITH ORDINALITY AS entry(topic_id, ordinal)
    WHERE (entry.ordinal - 1) % ${caseKinds}::int = 2
    UNION ALL
    SELECT topic.slug || '-old', topic.id FROM topics topic
    WHERE topic.id = ANY(${backgroundIds}::uuid[])`)
  await write(sql`/* seedExplainMergedTopicReferences */
    INSERT INTO topics (name, slug, created_via, bedrock_nova_multimodal_v1_content_sha256,
      merged_into_topic_id, merged_at, merged_by_id)
    SELECT entry.source, entry.source, 'system', decode(repeat('00', 32), 'hex'),
      entry.destination, CURRENT_TIMESTAMP, ${seedUser.id}
    FROM jsonb_to_recordset(${JSON.stringify(merges)}::jsonb) AS entry(source text, destination uuid)`)
  await write('/* analyzeExplainTopicReferenceCatalog */ ANALYZE topics, topic_aliases')

  const cases = topicsForInputs.map((topic, index): { reference: string; id: string | null } => {
    switch (index % caseKinds) {
      case 0:
        return { reference: topic.slug, id: topic.id }
      case 1:
        return { reference: topic.name.toUpperCase(), id: topic.id }
      case 2:
        return { reference: `${cohort}-alias-${index}`, id: topic.id }
      case 3:
        return { reference: `${cohort}-merged-${index}`, id: topic.id }
      default:
        return { reference: `${cohort}-missing-${index}`, id: null }
    }
  })
  const {
    rows: [corpus],
  } = await write<{ topics: number; aliases: number }>(sql`
    /* countExplainTopicReferenceCorpus */
    SELECT (SELECT count(*)::int FROM topics) AS topics,
      (SELECT count(*)::int FROM topic_aliases) AS aliases`)
  assert.ok(corpus)
  const scenario = 'topic-import-reference-resolution-at-cap'
  const resolvedCases = (caseKinds - 1) * casesPerKind
  // Per-kind topic row reads: direct slug (1) + merged slug (1) + direct name (1) + merged name
  // (1) + merge destination pk for slug & name (2) + alias target pk (1) + view_topics pk (4).
  const expectedTopicRows = 7 * casesPerKind + resolvedCases
  const maxTopicRows = expectedTopicRows + Math.ceil(casesPerKind * 0.5)
  const maxAliasRows = casesPerKind + Math.ceil(casesPerKind * 0.1)
  registerScenarioContract(scenario, {
    seededRows: { topics: corpus.topics, topic_aliases: corpus.aliases },
    forbidSequentialScans: ['topics', 'topic_aliases'],
    expectations: [
      { kind: 'noSeqScan', relation: 'topics' },
      { kind: 'noSeqScan', relation: 'topic_aliases' },
      {
        kind: 'usesIndexes',
        indexes: ['idx_topics__slug', 'idx_topics__name', 'topic_aliases_alias_key', 'topics_pkey'],
      },
      { kind: 'maxProcessedRows', relation: 'topics', max: maxTopicRows },
      { kind: 'maxProcessedRows', relation: 'topic_aliases', max: maxAliasRows },
    ],
  })
  await runAndCapture(
    scenario,
    async () => {
      const results = await getTopicsByReferenceBatch(cases.map(entry => entry.reference))
      assert.deepEqual(
        results.map(topic => topic?.id ?? null),
        cases.map(entry => entry.id),
      )
    },
    undefined,
    'getTopicsByReferenceBatch',
  )
}
