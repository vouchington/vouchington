import { beginTransaction } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import {
  buildMonthlyPartitionName,
  createMonthlyPartitions,
} from '@vouchington/postgres/partitions'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import {
  insertCopyrightHistoryActor,
  insertCopyrightHistoryNotice,
} from './copyright-history-hold-scene.mts'

const LIFECYCLE = 'copyright_notice_lifecycle_changes'

/** Own the historical month and its rows in one transaction with rollback on exit. */
export async function withCopyrightLifecycleRebuildScene(
  run: (scene: {
    query: TransactionQuery
    candidate: { table: string; partition: string; upperBound: Date }
    referenceDate: Date
    heldEventId: string
    readEvents: () => Promise<{ id: string; event: string }[]>
    readLegalClock: () => Promise<string>
    advanceLegalClock: () => Promise<void>
    appendLegalEvent: () => Promise<void>
  }) => Promise<void>,
): Promise<void> {
  await using query = await beginTransaction()
  const monthStart = new Date('2003-11-01T00:00:00Z')
  const candidate = {
    table: LIFECYCLE,
    partition: buildMonthlyPartitionName(LIFECYCLE, 2003, 11),
    upperBound: new Date('2003-12-01T00:00:00Z'),
  }
  await createMonthlyPartitions(query, {
    tables: [{ table: LIFECYCLE, pastMonths: 0, futureMonths: 0 }],
    baseDate: monthStart,
  })
  const held = await insertCopyrightHistoryActor(query)
  const other = await insertCopyrightHistoryActor(query)
  const heldCase = await insertCopyrightHistoryNotice(query, monthStart, held)
  const otherCase = await insertCopyrightHistoryNotice(query, monthStart, other)
  const { rows: events } = await query<{ id: string }>(sql`/* copyrightLifecycleRebuildEvents */
    INSERT INTO copyright_notice_lifecycle_changes
      (id, copyright_notice_id, change_type, changed_by_id)
    VALUES
      (${uuidv7({ msecs: monthStart.getTime() })}, ${heldCase}, 'notice_received', ${other}),
      (${uuidv7({ msecs: monthStart.getTime() + 1 })}, ${otherCase}, 'notice_received', ${other})
    RETURNING id`)
  await query(sql`/* copyrightLifecycleRebuildHold */
    INSERT INTO user_legal_preservation_holds (account_user_id, placed_by_id, reference_ciphertext)
    VALUES (${held}, ${other}, 'test hold')`)

  await run({
    query,
    candidate,
    referenceDate: new Date('2009-12-01T00:00:00Z'),
    heldEventId: events[0]!.id,
    async readEvents() {
      const { rows } = await query<{
        id: string
        event: string
      }>(sql`/* copyrightLifecycleRebuildReadEvents */
        SELECT event.id, to_jsonb(event)::text AS event
        FROM copyright_notice_lifecycle_changes event
        WHERE event.id = ANY(${events.map(event => event.id)}::uuid[])
        ORDER BY event.id`)
      return rows
    },
    async readLegalClock() {
      const { rows } = await query<{ clock: string }>(sql`/* copyrightLifecycleRebuildReadClock */
        SELECT encode(pg_catalog.timestamptz_send(last_legal_activity_at), 'hex') AS clock
        FROM copyright_notices WHERE id = ${heldCase}`)
      return rows[0]!.clock
    },
    async advanceLegalClock() {
      await query(sql`/* copyrightLifecycleRebuildChangeClock */
        UPDATE copyright_notices SET last_legal_activity_at = last_legal_activity_at + interval '1 second'
        WHERE id = ${heldCase}`)
    },
    async appendLegalEvent() {
      await query(sql`/* copyrightLifecycleRebuildAppendEvent */
        INSERT INTO copyright_notice_lifecycle_changes
          (id, copyright_notice_id, change_type, changed_by_id)
        VALUES (${uuidv7({ msecs: monthStart.getTime() + 2 })}, ${heldCase}, 'notice_received', ${other})`)
    },
  })
}
