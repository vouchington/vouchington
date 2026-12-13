import assert from 'node:assert/strict'
import { getTopicRelationPreviews } from '@services/topics/relation-previews'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'
import { withRollbackFixture } from './rollback-fixture.mts'

// Dense lists cross both page limits. Source metadata stays short.
const peerCount = 500
const peerRelations = 8
const sections = [
  ['relation__topic__category__topic', '04', 128],
  ['relation__topic__related__topic', '04', 128],
  ['relation__topic__faq__post', '05', 128],
  ['relation__topic__landing_page__url', '03', 4],
  ['relation__topic__terms_of_service__url', '03', 2],
  ['relation__topic__publisher_type__topic', '04', 3],
] as const

export async function runTopicRelationPreviews() {
  await withRollbackFixture(async transaction => {
    // A fresh ID forces an anonymous cache miss even on repeated local runs.
    const {
      rows: [topic],
    } = await transaction<{ id: string; topic_type: string }>(
      `/* seedPreviewSource */ INSERT INTO topics
       (name, slug, topic_type, gemini_embedding_2_content_sha256, created_via)
       VALUES ('Preview source', 'explain-preview-source', 'rss_feed', sha256('preview'), 'system')
       RETURNING id, topic_type`,
    )
    assert.ok(topic)
    const peers = Array.from({ length: peerCount }, (_, i) => seedUuid(3000 + i, '04'))
    for (const [table, tag, count] of sections) {
      const objects = Array.from({ length: 128 }, (_, i) => seedUuid(100 + i, tag))
      await transaction(
        `/* seedPreviewRelations */ WITH inserted AS (
          INSERT INTO ${table} (subject_id, object_id, created_by_id, votes_score_up, votes_count_up)
          SELECT s.id, o.id, $4, 1 + o.n % 7, 1 + o.n % 7
          FROM unnest($1::uuid[]) AS s(id)
          CROSS JOIN unnest($2::uuid[]) WITH ORDINALITY AS o(id,n)
          WHERE o.n <= CASE WHEN s.id = $3 THEN $5::int ELSE $7::int END
          RETURNING id, subject_id, object_id
        )
        INSERT INTO ${table}__votes (subject_id, entity_relation_id, user_id, score)
        SELECT subject_id, id, $4, 1 FROM inserted WHERE object_id = ANY($6::uuid[])`,
        [
          [topic.id, ...peers],
          objects,
          topic.id,
          seedUser.id,
          count,
          objects.filter((_, i) => i % 2 === 0),
          peerRelations,
        ],
      )
      await transaction(`/* analyzePreviewRelations */ ANALYZE ${table}, ${table}__votes`)
    }

    for (const viewer of [
      { kind: 'anonymous' },
      { kind: 'user', userId: seedUser.id, staffRole: null },
    ] as const) {
      const signedIn = viewer.kind === 'user'
      const label = signedIn
        ? 'topic-relation-previews-signed-in'
        : 'topic-relation-previews-anonymous'
      const limit = signedIn ? 100 : 25
      // Custom plans can sort each matching section before LIMIT, then sort the combined page.
      const sortInputs = sections.reduce(
        (sum, [, , count]) => sum + count + Math.min(count, limit + 1),
        0,
      )
      registerScenarioContract(label, {
        crossPartition: {
          crawls:
            'URL previews resolve the latest crawl for each selected URL across retained months.',
        },
        expectations: [
          { kind: 'maxInputRows', nodeType: 'Sort', ignoreSubplanSorts: true, max: sortInputs },
          ...sections.flatMap(([relation, , count]) => [
            { kind: 'maxProcessedRows' as const, relation, max: count },
            {
              kind: 'maxProcessedRows' as const,
              relation: `${relation}__votes`,
              max: signedIn ? Math.min(count, limit + 1) : 0,
            },
          ]),
        ],
        seededRows: Object.fromEntries(
          sections.map(([table, , count]) => [table, peerCount * peerRelations + count]),
        ),
      })
      await runAndCapture(
        label,
        async () => {
          const pages = await getTopicRelationPreviews(viewer, topic)
          assert.equal(pages.length, sections.length)
          for (const { parsed, relations, votes, hasNextPage } of pages) {
            const section = sections.find(([table]) => table === parsed.metadata.table_name)
            assert.ok(section)
            assert.equal(relations.length, Math.min(limit, section[2]))
            assert.equal(hasNextPage, section[2] > limit)
            assert.equal(votes.length > 0, signedIn)
          }
        },
        undefined,
        'getTopicRelationPreviews',
      )
    }
  })
}
