import assert from 'node:assert/strict'
import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import { encodeCursor, encodeScopedPreciseTimestampCursor } from '@modules/pagination'
import {
  copyrightEmailIntakeQueueParser,
  listCopyrightStaffEmailIntakePage,
} from '@services/copyright-notices/copyright-email-intake-page'
import { COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX } from '@services/copyright-notices/config'
import {
  reconcileCopyrightStaffEmailQueueStates,
  searchCopyrightStaffEmailQueueIntakeIds,
} from '@services/copyright-notices/staff-email-queue-reconcile'
import { copyrightStaffEmailIntakeQueueCursorScope } from '@services/copyright-notices/read-models-staff-email-intakes'
import { getCapturedQueries } from '@voucha/test-helpers/explain-analyze'
import { projectCopyrightStaffEmailQueueFixtures } from '@voucha/test-helpers/copyright-staff-email-queue-projection'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { PURGE_EVIDENCE_SEEDED_ROWS } from '../seed-data/copyright-case-purge-volume.mts'
import {
  seedCopyrightStaffEmailQueue,
  STAFF_EMAIL_QUEUE_RECEIVED_AT,
} from '../seed-data/copyright-staff-email-queue.mts'

const PAGE_SIZE = 100
const scenario = 'copyright-staff-email-queue-at-cap'
const queryName = 'searchCopyrightStaffEmailIntakes'
const intakeRelation = 'copyright_notice_email_intakes'
const reconcileScenario = 'copyright-staff-email-queue-reconcile-page'
const reconcileQueryName = 'searchCopyrightStaffEmailQueueIntakeIds'

export async function runCopyrightStaffEmailQueueScenario(): Promise<void> {
  // Later delivery captures use the queue projection of the shared intake corpus.
  await projectCopyrightStaffEmailQueueFixtures(null)
  try {
    await using transaction = await beginTransaction()
    const { eligibleIds, replyId, intakeIds } = await seedCopyrightStaffEmailQueue(
      transaction,
      2 * PAGE_SIZE + 1,
    )
    await projectCopyrightStaffEmailQueueFixtures(intakeIds, transaction)
    await analyzeCopyrightStaffEmailQueue(transaction)
    const seededRows = intakeIds.length
    registerScenarioContract(reconcileScenario, {
      seededRows: {
        copyright_notice_email_intake_queue_states: seededRows + PURGE_EVIDENCE_SEEDED_ROWS,
        [intakeRelation]: seededRows + PURGE_EVIDENCE_SEEDED_ROWS,
      },
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        { kind: 'maxProcessedRows', relation: intakeRelation, max: PAGE_SIZE + 1 },
        { kind: 'usesIndexes', indexes: ['copyright_notice_email_intakes_pkey'], noSort: true },
        { kind: 'noSeqScan', relation: intakeRelation },
      ],
    })
    registerScenarioContract(scenario, {
      seededRows: {
        copyright_notice_email_intake_queue_states: seededRows + PURGE_EVIDENCE_SEEDED_ROWS,
        [intakeRelation]: seededRows + PURGE_EVIDENCE_SEEDED_ROWS,
        copyright_notice_email_intake_receipts: seededRows + PURGE_EVIDENCE_SEEDED_ROWS,
        copyright_notice_delivery_work_items: 0,
        copyright_notice_email_intake_notice_links: PURGE_EVIDENCE_SEEDED_ROWS,
        copyright_notice_email_intake_parses: 0,
        copyright_notice_email_thread_references: 2,
        copyright_notice_email_message_ancestors: 1,
        copyright_notice_thread_retention_activities: 0,
      },
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        { kind: 'queryBinds', token: 'LEAST' },
        {
          kind: 'maxProcessedRows',
          relation: 'copyright_notice_email_intake_queue_states',
          max: PAGE_SIZE + 1,
        },
        { kind: 'maxProcessedRows', relation: intakeRelation, max: PAGE_SIZE + 1 },
        {
          kind: 'maxProcessedRows',
          relation: 'copyright_notice_email_intake_notice_links',
          max: 0,
        },
        {
          kind: 'usesIndexes',
          indexes: [
            'idx_copyright_notice_email_intake_queue_states__received_id',
            'uq_copyright_notice_email_intake_notice_links__intake_id',
          ],
        },
        { kind: 'noSeqScan', relation: 'copyright_notice_email_intake_queue_states' },
        { kind: 'noSeqScan', relation: intakeRelation },
        { kind: 'noSeqScan', relation: 'copyright_notice_email_intake_notice_links' },
        { kind: 'maxBitmapIndexRows', max: 0 },
        { kind: 'maxInputRows', nodeType: 'Sort', captureIndex: 0, max: 103.03 },
        { kind: 'maxInputRows', nodeType: 'Sort', captureIndex: 1, max: 101 },
      ],
    })
    const moderator = { ...seedUser, roles: ['moderator'] }
    const cursorFor = (id: string) =>
      encodeScopedPreciseTimestampCursor(
        STAFF_EMAIL_QUEUE_RECEIVED_AT,
        id,
        copyrightStaffEmailIntakeQueueCursorScope,
      )
    const firstIds = eligibleIds.slice(0, PAGE_SIZE)
    const nextIds = eligibleIds.slice(PAGE_SIZE, 2 * PAGE_SIZE)
    const firstEndId = firstIds.at(-1)!
    await runAndCapture(
      scenario,
      async () => {
        const initial = copyrightEmailIntakeQueueParser.parse({})
        assert.equal(initial.limit, PAGE_SIZE)
        const first = await listCopyrightStaffEmailIntakePage(moderator, initial, {
          query: transaction,
        })
        assert.deepEqual(
          first.copyright_email_intakes.map(intake => intake.id),
          firstIds,
        )
        assert.deepEqual(first.page_info, {
          has_next_page: true,
          start_cursor: cursorFor(firstIds[0]!),
          end_cursor: cursorFor(firstEndId),
        })
        assert.equal(
          first.copyright_email_intakes.find(intake => intake.id === replyId)?.review_path,
          'unresolved_thread',
        )
        const continuation = copyrightEmailIntakeQueueParser.parse({
          after: first.page_info.end_cursor!,
          limit: String(PAGE_SIZE),
        })
        const next = await listCopyrightStaffEmailIntakePage(moderator, continuation, {
          query: transaction,
        })
        assert.deepEqual(
          next.copyright_email_intakes.map(intake => intake.id),
          nextIds,
        )
        assert.deepEqual(next.page_info, {
          has_next_page: true,
          start_cursor: cursorFor(nextIds[0]!),
          end_cursor: cursorFor(nextIds.at(-1)!),
        })
      },
      undefined,
      queryName,
      {
        transaction,
        exactCapturedNames: [queryName, queryName],
        afterCapture: async () => {
          const [first, next] = getCapturedQueries()
          const bound = [
            COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX,
            COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX,
            PAGE_SIZE + 1,
          ]
          assert.deepEqual(first?.values.slice(-3), bound)
          assert.deepEqual(next?.values.slice(-5), [
            STAFF_EMAIL_QUEUE_RECEIVED_AT,
            firstEndId,
            ...bound,
          ])
        },
      },
    )
    const walkedIds: string[] = []
    await runAndCapture(
      reconcileScenario,
      async () => {
        const page = await searchCopyrightStaffEmailQueueIntakeIds(
          { after: encodeCursor({ id: firstEndId }), limit: PAGE_SIZE },
          transaction,
        )
        assert.equal(page.results.length, PAGE_SIZE)
        assert.equal(page.page_info.has_next_page, true)
        walkedIds.push(...page.results)
      },
      undefined,
      reconcileQueryName,
      { transaction, exactCapturedNames: [reconcileQueryName] },
    )
    // The projection was derived from the same facts, so reconciling the page changes nothing.
    assert.equal(await reconcileCopyrightStaffEmailQueueStates(walkedIds, transaction), 0)
  } finally {
    await analyzeCopyrightStaffEmailQueue(write)
  }
}

async function analyzeCopyrightStaffEmailQueue(query: QueryExecutor): Promise<void> {
  await query(`/* analyzeCopyrightStaffEmailQueue */
      ANALYZE copyright_notice_email_intake_queue_states, copyright_notice_email_intakes, copyright_notice_email_intake_receipts,
        copyright_notice_email_thread_references, copyright_notice_email_message_ancestors`)
}
