import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { relationLimitsConfig } from '@services/entity-relations/relation-limits-config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { getPostRelatedUrlIds } from '@services/posts/create/source-url-relation'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { partitionIndexNames } from './story-post-url-prefix-setup.mts'
import { contentHash } from '../seed-data/common.mts'

// Default post_related_url limit in entity-relations/relation-limits-config.mts.
const PAGE_SIZE = 1_000
const ACTIVE_LINKS = 2 * PAGE_SIZE

export async function runPostCreatedRecoveryCapacity(): Promise<void> {
  const indexes = await partitionIndexNames('idx_relation__post__related__url__subject__recovery')
  await relationLimitsConfig.waitForInitialization()
  const restore = overrideDynamicConfigFieldsForTest(relationLimitsConfig, {
    post_related_url: PAGE_SIZE,
  })
  try {
    await using transaction = await beginTransaction()
    const fixture = await seedRecoveryLinks(transaction)
    await transaction(
      '/* analyzePostCreatedRecoveryCapacity */ ANALYZE relation__post__related__url',
    )
    const scenario = 'post-created-recovery-related-urls-at-cap'
    const queryName = 'getPostRelatedUrlIds'
    registerScenarioContract(scenario, {
      expectations: [
        {
          kind: 'maxProcessedRows',
          relation: 'relation__post__related__url',
          max: PAGE_SIZE + 1,
        },
        {
          kind: 'usesIndexes',
          indexes,
          anyOf: true,
          noSort: true,
          maxRows: PAGE_SIZE + 1,
        },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        assert.equal(fixture.activeUrls.length, ACTIVE_LINKS)
        const urlIds = await getPostRelatedUrlIds(fixture.postId, {
          readOnly: false,
          query: transaction,
        })
        assert.deepEqual(urlIds.toSorted(), fixture.activeUrls)
      },
      undefined,
      queryName,
      { exactCapturedNames: [queryName, queryName], transaction },
    )
  } finally {
    restore()
    await write(
      '/* restorePostCreatedRecoveryCapacityStats */ ANALYZE relation__post__related__url',
    )
  }
}

async function seedRecoveryLinks(query: TransactionQuery) {
  const hostname = `story-recovery-${randomUUID()}.example.com`
  const { rows: hostnames } = await query<{ id: string }>(sql`
    /* seedPostCreatedRecoveryHostname */
    INSERT INTO url_hostnames (hostname) VALUES (${hostname}) RETURNING id`)
  const hostnameId = hostnames[0]!.id
  const { rows: urls } = await query<{ id: string; url: string }>(sql`
    /* seedPostCreatedRecoveryUrls */
    INSERT INTO urls (url, hostname_id, search_params)
    SELECT 'https://' || ${hostname} || '/' || n, ${hostnameId}, '{}'::jsonb
    FROM generate_series(1, ${ACTIVE_LINKS * 3}) n
    RETURNING id, url`)
  const urlIds = urls
    .toSorted((a, b) => Number(a.url.split('/').at(-1)) - Number(b.url.split('/').at(-1)))
    .map(row => row.id)
  const hash = contentHash('post-created-recovery-capacity')
  const { rows: posts } = await query<{ id: string }>(sql`
    /* seedPostCreatedRecoveryStories */
    INSERT INTO posts (created_via, post_type, title, markdown, created_by_id, approved_at,
      gemini_embedding_2_content_sha256, llm_moderation_content_sha256)
    SELECT 'system', 'story', 'Recovery story ' || n, '', ${seedUser.id}, CURRENT_TIMESTAMP, ${hash}, ${hash}
    FROM generate_series(1, 2) n RETURNING id`)
  const postIds = posts.map(row => row.id)
  const postId = postIds[0]!
  await query(sql`
    /* seedPostCreatedRecoveryLinks */
    INSERT INTO relation__post__related__url
      (subject_id, object_id, created_by_id, votes_score_up, votes_count_up, deleted_at)
    SELECT CASE WHEN n <= ${ACTIVE_LINKS * 2} THEN ${postId}::uuid ELSE ${postIds[1]}::uuid END,
      url_id, ${seedUser.id},
      CASE WHEN n > ${ACTIVE_LINKS} AND n <= ${ACTIVE_LINKS * 2} AND n % 2 = 0 THEN 0 ELSE 1 END,
      CASE WHEN n > ${ACTIVE_LINKS} AND n <= ${ACTIVE_LINKS * 2} AND n % 2 = 0 THEN 0 ELSE 1 END,
      CASE WHEN n > ${ACTIVE_LINKS} AND n <= ${ACTIVE_LINKS * 2} AND n % 2 = 1 THEN CURRENT_TIMESTAMP END
    FROM unnest(${urlIds}::uuid[]) WITH ORDINALITY AS fixture(url_id, n)`)
  return { postId, activeUrls: urlIds.slice(0, ACTIVE_LINKS).toSorted() }
}
