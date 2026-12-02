import assert from 'node:assert/strict'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { cleanupDeletedConversationPage } from '@services/data-retention/cleanup-deleted-conversations'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { withFixtureSavepoint } from './with-fixture-savepoint.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import {
  conversationRetentionPageSize as pageSize,
  seedDeletedConversationRetentionCapacity,
} from './deleted-conversation-retention-fixture.mts'

export async function runDeletedConversationRetentionCapacityScenarios() {
  try {
    await using query = await beginTransaction()
    const fixture = await seedDeletedConversationRetentionCapacity(query)
    await query(`/* analyzeConversationRetentionCapacity */
      ANALYZE conversations, conversation_messages, conversation_participants,
        notification_push_intent_subscription_receipts`)
    await runReceiptPage(query, fixture)
    await runMessagePage(query, fixture)
    await runParticipantPage(query, fixture)
  } finally {
    // Shrink the indexes before conversation-messages-at-cap, including the aborted inserts.
    await write(
      '/* restoreConversationRetentionStats */ VACUUM (FULL, ANALYZE) conversations, conversation_messages, conversation_participants',
    )
    await write(
      '/* restoreConversationReceiptRetentionStats */ ANALYZE notification_push_intent_subscription_receipts',
    )
  }
}

type Fixture = Awaited<ReturnType<typeof seedDeletedConversationRetentionCapacity>>

async function advanceAfter(query: TransactionQuery, previousId: string | null) {
  await query(sql`
    /* positionConversationRetentionCapacity */
    INSERT INTO operational_tombstone_retention_cursors (cleanup_name, cursor_at, cursor_record_id, sweep_cutoff_at)
    VALUES ('deleted_conversations', (SELECT deleted_at FROM conversations WHERE id = ${previousId}),
      ${previousId}, '1900-01-02'::timestamptz)
    ON CONFLICT (cleanup_name) DO UPDATE SET cursor_at = EXCLUDED.cursor_at,
      cursor_record_id = EXCLUDED.cursor_record_id, sweep_cutoff_at = EXCLUDED.sweep_cutoff_at
  `)
}

async function runReceiptPage(query: TransactionQuery, fixture: Fixture) {
  const scenario = 'deleted-conversation-receipt-retention-at-cap'
  const name = 'deleteDeletedConversationNotificationReceiptPage'
  registerScenarioContract(scenario, {
    allowEmptyResult: true,
    expectations: [
      {
        kind: 'maxProcessedRows',
        relation: 'notification_push_intent_subscription_receipts',
        max: pageSize,
      },
      {
        kind: 'usesIndexes',
        indexes: ['notification_push_intent_subscription_receipts_pkey'],
        noSort: true,
      },
    ],
    seededRows: fixture.seededRows,
  })
  await runAndCapture(
    scenario,
    () =>
      withFixtureSavepoint(query, async () => {
        await advanceAfter(query, null)
        assert.equal((await cleanupDeletedConversationPage(query, pageSize, {})).hasMore, true)
        assert.deepEqual(
          await remainingReceipts(query, fixture.notificationId),
          fixture.receiptIds.slice(pageSize),
        )
        assert.deepEqual(
          await remainingReceipts(query, fixture.backgroundNotification),
          fixture.otherReceiptIds,
        )
      }),
    undefined,
    name,
    { transaction: query },
  )
}

async function remainingReceipts(query: TransactionQuery, notificationId: string) {
  const { rows } = await query<{ subscription_id: string }>(sql`
    /* inspectConversationRetentionCapacity:receipts */
    SELECT subscription_id FROM notification_push_intent_subscription_receipts
    WHERE user_id = ${seedUser.id} AND notification_id = ${notificationId}
    ORDER BY subscription_id
  `)
  return rows.map(row => row.subscription_id)
}

async function runMessagePage(query: TransactionQuery, fixture: Fixture) {
  const scenario = 'deleted-conversation-message-retention-at-cap'
  const name = 'deleteConversationMessagePage'
  registerScenarioContract(scenario, {
    allowEmptyResult: true,
    expectations: [
      { kind: 'singleLeaf', parent: 'conversation_messages', key: 'conversation_id' },
      { kind: 'noSeqScan', relation: 'conversation_messages' },
      { kind: 'maxProcessedRows', relation: 'conversation_messages', max: 2 * pageSize },
    ],
    seededRows: fixture.seededRows,
  })
  await runAndCapture(
    scenario,
    () =>
      withFixtureSavepoint(query, async () => {
        await advanceAfter(query, fixture.receiptConversation)
        assert.equal((await cleanupDeletedConversationPage(query, pageSize, {})).hasMore, true)
        const { rows } = await query<{ id: string }>(sql`
        /* inspectConversationRetentionCapacity:messages */
        SELECT id FROM conversation_messages
        WHERE conversation_id IN (${fixture.messageConversation}, ${fixture.backgroundId})
        ORDER BY id
      `)
        const expected = [
          ...fixture.messageIds.slice(pageSize),
          ...fixture.otherMessageIds,
        ].toSorted()
        assert.deepEqual(
          rows.map(row => row.id),
          expected,
        )
      }),
    undefined,
    name,
    { transaction: query },
  )
}

async function runParticipantPage(query: TransactionQuery, fixture: Fixture) {
  const scenario = 'deleted-conversation-participant-retention-at-cap'
  const name = 'deleteConversationParticipantPage'
  registerScenarioContract(scenario, {
    allowEmptyResult: true,
    expectations: [
      {
        kind: 'maxProcessedRows',
        relation: 'conversation_participants',
        max: 2 * fixture.participantIds.length,
      },
      { kind: 'usesIndexes', indexes: ['conversation_participants_pkey'], noSort: true },
    ],
    seededRows: fixture.seededRows,
  })
  await runAndCapture(
    scenario,
    () =>
      withFixtureSavepoint(query, async () => {
        await advanceAfter(query, fixture.messageConversation)
        assert.equal(fixture.participantIds.length, 50)
        assert.equal((await cleanupDeletedConversationPage(query, pageSize, {})).hasMore, true)
        const { rows } = await query<{ id: string }>(sql`
        /* inspectConversationRetentionCapacity:participants */
        SELECT id FROM conversation_participants
        WHERE conversation_id = ANY(${[fixture.participantConversation, ...fixture.otherConversationIds]}::uuid[])
        ORDER BY id
      `)
        assert.deepEqual(
          rows.map(row => row.id),
          fixture.otherParticipantIds,
        )
      }),
    undefined,
    name,
    { transaction: query },
  )
}
