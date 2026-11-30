import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { encodeScopedPreciseTimestampCursor } from '@modules/pagination'
import {
  copyrightEmailIntakeQueueParser,
  listCopyrightStaffEmailIntakePage,
} from '@services/copyright-notices/copyright-email-intake-page'
import { COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX } from '@services/copyright-notices/config'
import { copyrightStaffEmailIntakeQueueCursorScope } from '@services/copyright-notices/read-models-staff-email-intakes'
import { getCapturedQueries } from '@voucha/test-helpers/explain-analyze'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { PURGE_EVIDENCE_SEEDED_ROWS } from '../seed-data/copyright-case-purge-volume.mts'
import {
  seedCopyrightStaffEmailQueue,
  STAFF_EMAIL_QUEUE_BACKGROUND_RECEIVED_AT,
  STAFF_EMAIL_QUEUE_RECEIVED_AT,
} from '../seed-data/copyright-staff-email-queue.mts'

const PAGE_SIZE = 100
const scenario = 'copyright-staff-email-queue-at-cap'
const queryName = 'searchCopyrightStaffEmailIntakes'
const intakeRelation = 'copyright_notice_email_intakes'

export async function runCopyrightStaffEmailQueueScenario(): Promise<void> {
  const { eligibleIds, backgroundIds, replyId, seededRows, cleanup } =
    await seedCopyrightStaffEmailQueue(2 * PAGE_SIZE + 1)
  try {
    await write(`/* analyzeCopyrightStaffEmailQueue */
      ANALYZE copyright_notice_email_intakes, copyright_notice_email_intake_receipts,
        copyright_notice_email_thread_references, copyright_notice_email_message_ancestors`)
    registerScenarioContract(scenario, {
      seededRows: {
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
          relation: intakeRelation,
          max: COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX,
        },
        { kind: 'maxProcessedRows', relation: intakeRelation, captureIndex: 0, max: 201 },
        { kind: 'maxProcessedRows', relation: intakeRelation, captureIndex: 1, max: 202 },
        {
          kind: 'maxProcessedRows',
          relation: 'copyright_notice_email_intake_notice_links',
          max: 0,
        },
        {
          kind: 'usesIndexes',
          indexes: [
            'idx_copyright_notice_email_intakes__received_id',
            'uq_copyright_notice_email_intake_notice_links__intake_id',
          ],
        },
        { kind: 'noSeqScan', relation: intakeRelation },
        { kind: 'noSeqScan', relation: 'copyright_notice_email_intake_notice_links' },
        { kind: 'maxBitmapIndexRows', max: 0 },
        { kind: 'maxInputRows', nodeType: 'Sort', captureIndex: 0, max: 103.03 },
        { kind: 'maxInputRows', nodeType: 'Sort', captureIndex: 1, max: 101 },
        { kind: 'maxInputRows', nodeType: 'Sort', captureIndex: 2, max: 2 },
        { kind: 'maxInputRows', nodeType: 'Sort', captureIndex: 3, max: 1 },
      ],
    })
    const moderator = { ...seedUser, roles: ['moderator'] }
    const cursorFor = (id: string, timestamp = STAFF_EMAIL_QUEUE_RECEIVED_AT) =>
      encodeScopedPreciseTimestampCursor(timestamp, id, copyrightStaffEmailIntakeQueueCursorScope)
    const firstIds = eligibleIds.slice(0, PAGE_SIZE)
    const nextIds = eligibleIds.slice(PAGE_SIZE, 2 * PAGE_SIZE)
    const firstEndId = firstIds.at(-1)!
    // After the second page, three foreground rows remain (one eligible and two decoys).
    const shortEnd = cursorFor(
      backgroundIds[COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX - 4]!,
      STAFF_EMAIL_QUEUE_BACKGROUND_RECEIVED_AT,
    )
    const emptyEnd = cursorFor(
      backgroundIds[2 * COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX - 4]!,
      STAFF_EMAIL_QUEUE_BACKGROUND_RECEIVED_AT,
    )
    await runAndCapture(
      scenario,
      async () => {
        const initial = copyrightEmailIntakeQueueParser.parse({})
        assert.equal(initial.limit, PAGE_SIZE)
        const first = await listCopyrightStaffEmailIntakePage(moderator, initial)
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
        const next = await listCopyrightStaffEmailIntakePage(moderator, continuation)
        assert.deepEqual(
          next.copyright_email_intakes.map(intake => intake.id),
          nextIds,
        )
        assert.deepEqual(next.page_info, {
          has_next_page: true,
          start_cursor: cursorFor(nextIds[0]!),
          end_cursor: cursorFor(nextIds.at(-1)!),
        })
        const short = await listCopyrightStaffEmailIntakePage(moderator, {
          after: next.page_info.end_cursor!,
          limit: PAGE_SIZE,
        })
        assert.deepEqual(
          short.copyright_email_intakes.map(intake => intake.id),
          eligibleIds.slice(-1),
        )
        assert.deepEqual(short.page_info, {
          has_next_page: true,
          start_cursor: cursorFor(eligibleIds.at(-1)!),
          end_cursor: shortEnd,
        })
        const empty = await listCopyrightStaffEmailIntakePage(moderator, {
          after: short.page_info.end_cursor!,
          limit: PAGE_SIZE,
        })
        assert.deepEqual(empty, {
          copyright_email_intakes: [],
          page_info: { has_next_page: true, start_cursor: null, end_cursor: emptyEnd },
        })
      },
      undefined,
      queryName,
      {
        exactCapturedNames: [queryName, queryName, queryName, queryName],
        afterCapture: async () => {
          const [first, next] = getCapturedQueries()
          const bound = [
            COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX,
            COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX,
            COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX,
            COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX,
            PAGE_SIZE + 1,
          ]
          assert.deepEqual(first?.values.slice(-5), bound)
          assert.deepEqual(next?.values.slice(-7), [
            STAFF_EMAIL_QUEUE_RECEIVED_AT,
            firstEndId,
            ...bound,
          ])
        },
      },
    )
  } finally {
    await cleanup()
  }
}
