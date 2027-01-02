import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  getTransactionClient,
  beginTransaction,
  write,
  type TransactionQuery,
} from '@data-stores/psql'
import sql from 'sql-template-strings'
import {
  getApplicationQuestions,
  setApplicationQuestions,
  type ApplicationQuestionInput,
} from '@services/communities/applications/questions'
import {
  COMMUNITY_APPLICATION_LIMIT_MAX_VALUES,
  communityApplicationLimitsConfig,
} from '@services/communities/applications/question-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'

export async function runApplicationQuestions(): Promise<void> {
  const scenario = 'community-application-questions-write-at-cap'
  const cap = COMMUNITY_APPLICATION_LIMIT_MAX_VALUES.questions_per_community
  try {
    await using transaction = await beginTransaction()
    const { rows: communities } = await transaction<{
      id: string
      application_form_revision: string
    }>(sql`/* seedApplicationQuestionWriteCommunities */
    INSERT INTO communities (name, slug, created_by_id, created_via)
    SELECT 'Explain form replacement', ${`explain-form-${randomUUID()}`} || '-' || n, ${seedUser.id}, 'system'
    FROM generate_series(0, 4) AS series(n)
    RETURNING id, application_form_revision
  `)
    const communityIds = communities.map(community => community.id)
    const [communityId] = communityIds
    assert.equal(communityIds.length, 5)
    assert(communityId)

    await transaction(sql`/* seedApplicationQuestionWriteOwner */
      INSERT INTO community_members (community_id, user_id, role)
      VALUES (${communityId}, ${seedUser.id}, 'owner')
      ON CONFLICT DO NOTHING
    `)
    const { rows: before } =
      await transaction<QuestionRow>(sql`/* seedApplicationQuestionWriteHistory */
      INSERT INTO community_application_questions (community_id, question, order_index, deleted_at)
      SELECT community_id, 'Prior version ' || version || ' question ' || position, position,
        CASE WHEN version <> 0 THEN CURRENT_TIMESTAMP END
      FROM unnest(${communityIds}::uuid[]) AS forms(community_id)
      CROSS JOIN generate_series(0, ${cap - 1}) AS positions(position)
      CROSS JOIN generate_series(0, 3) AS versions(version)
      RETURNING id, community_id, deleted_at
    `)
    const retiredIds = before
      .filter(row => row.community_id === communityId && row.deleted_at === null)
      .map(row => row.id)
    assert.equal(before.length, communityIds.length * 4 * cap)
    assert.equal(retiredIds.length, cap)
    const replacement: ApplicationQuestionInput[] = Array.from({ length: cap }, (_, i) => ({
      question: `New question ${i + 1}`,
      field_type: 'short_text',
    }))
    const survivors = before.filter(
      row => row.community_id !== communityId || row.deleted_at !== null,
    )
    const replacementIds: string[] = []
    await transaction(
      '/* analyzeApplicationQuestionWriteCorpus */ ANALYZE community_application_questions',
    )
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'usesIndexes', indexes: ['idx_community_application_questions__comm_order'] },
        { kind: 'maxProcessedRows', relation: 'community_application_questions', max: cap * 4 },
      ],
      forbidSequentialScans: ['community_application_questions'],
    })
    await communityApplicationLimitsConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(communityApplicationLimitsConfig, {
      questions_per_community: cap,
    })
    try {
      const client = getTransactionClient(transaction)
      await runAndCapture(
        scenario,
        async () => {
          await client.query(
            '/* beginObservedApplicationQuestionWrite */ SAVEPOINT application_question_write',
          )
          const { questions: result } = await setApplicationQuestions(
            seedUser.id,
            communityId,
            communities[0]!.application_form_revision,
            replacement,
            {
              query: transaction,
            },
          )
          assert.equal(result.length, cap)
          assert.equal(new Set(result.map(row => row.id)).size, cap)
          result.forEach((row, position) => {
            assert.equal(row.community_id, communityId)
            assert.equal(row.order_index, position)
            assert.equal(row.question, replacement[position]!.question)
            assert.equal(row.deleted_at, null)
            replacementIds.push(row.id)
          })
        },
        undefined,
        'setApplicationQuestions',
        {
          transaction,
          afterCapture: async () => {
            const current = await getApplicationQuestions(communityId, { query: transaction })
            assert.deepEqual(
              current.map(row => row.id),
              replacementIds,
            )
            await assertQuestionHistory(transaction, communityIds, retiredIds, survivors)
            await client.query(
              '/* rollbackObservedApplicationQuestionWrite */ ROLLBACK TO SAVEPOINT application_question_write',
            )
            await client.query(
              '/* releaseObservedApplicationQuestionWrite */ RELEASE SAVEPOINT application_question_write',
            )
          },
        },
      )
    } finally {
      restore()
    }
  } finally {
    await write(
      '/* restoreApplicationQuestionWriteStats */ ANALYZE community_application_questions',
    )
  }
}

type QuestionRow = { id: string; community_id: string; deleted_at: Date | null }

async function assertQuestionHistory(
  transaction: TransactionQuery,
  communityIds: string[],
  retiredIds: string[],
  survivors: QuestionRow[],
): Promise<void> {
  const { rows } = await transaction<QuestionRow>(sql`/* assertApplicationQuestionWriteHistory */
    SELECT id, community_id, deleted_at FROM community_application_questions
    WHERE community_id = ANY(${communityIds}::uuid[])
      AND id = ANY(${[...retiredIds, ...survivors.map(row => row.id)]}::uuid[])
    ORDER BY id
  `)
  const byId = new Map(rows.map(row => [row.id, row]))
  assert.equal(rows.length, retiredIds.length + survivors.length)
  retiredIds.forEach(id => assert(byId.get(id)?.deleted_at))
  survivors.forEach(row => assert.deepEqual(byId.get(row.id), row))
}
