import {
  psql,
  read,
  write,
  type QueryExecutor,
  type TransactionQuery,
} from '../data-stores/psql/index.mts'
import { runWithCapturedQueries } from '../data-stores/psql/query-capture.mts'
import { decryptSecret, encryptSecret } from '../modules/token-secrets/index.mts'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import { vi } from 'vitest'

export async function insertTestAccountCopyrightRationale(
  accountUserId: string,
  recordedById: string,
  recordedAt: Date,
): Promise<string> {
  const rationaleId = uuidv7({ msecs: recordedAt.getTime() })
  await write(
    `/* insertTestAccountCopyrightRationale:rationale */
     INSERT INTO copyright_decision_rationales
       (id, account_user_id, recorded_by_id, tool_name, rationale_ciphertext)
     VALUES ($1::uuid, $2::uuid, $3::uuid, 'reinstate_copyright_repeat_infringer', $4::text)`,
    [
      rationaleId,
      accountUserId,
      recordedById,
      encryptSecret('synthetic rationale', `copyright-decision-rationale:${rationaleId}`),
    ],
  )
  return rationaleId
}

/** Same account row lock and encrypted hold write as the production hold placement path. */
export async function placeTestAccountPreservationHold(
  query: TransactionQuery,
  accountUserId: string,
  placedById: string,
): Promise<void> {
  const holdId = uuidv7()
  await query(
    `/* placeTestAccountPreservationHold:lock */
     SELECT deleted_at FROM users WHERE id = $1::uuid FOR NO KEY UPDATE`,
    [accountUserId],
  )
  await query(
    `/* placeTestAccountPreservationHold:insert */
     INSERT INTO user_legal_preservation_holds
       (id, account_user_id, placed_by_id, reference_ciphertext)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::text)`,
    [
      holdId,
      accountUserId,
      placedById,
      encryptSecret('synthetic hold', `user-legal-preservation-hold:${holdId}`),
    ],
  )
}

export type TestCopyrightMcpAuditRow = {
  id: string
  correlation_id: string
  jsonrpc_method: string | null
  tool_name: string | null
  outcome: string
}

/** Reads the persisted audit identity needed to verify its authenticated ciphertext. */
export async function readTestCopyrightMcpAuditRows(actorUserId: string) {
  const { rows } = await read<TestCopyrightMcpAuditRow>(sql`/* readTestCopyrightMcpAuditRows */
    SELECT id, correlation_id, jsonrpc_method, tool_name, outcome
    FROM mcp_call_audit_events
    WHERE actor_user_id = ${actorUserId}
    ORDER BY id
  `)
  return rows
}

export type TestCopyrightDecisionRationale = {
  id: string
  copyright_notice_id: string | null
  account_user_id: string | null
  tool_name: string
  rationale_ciphertext: string
}

export async function readTestCopyrightDecisionRationales(recordedById: string) {
  const { rows } =
    await read<TestCopyrightDecisionRationale>(sql`/* readTestCopyrightDecisionRationales */
    SELECT id, copyright_notice_id, account_user_id, tool_name, rationale_ciphertext
    FROM copyright_decision_rationales
    WHERE recorded_by_id = ${recordedById}
    ORDER BY id
  `)
  return rows
}

export function decryptTestCopyrightDecisionRationale(
  row: Pick<TestCopyrightDecisionRationale, 'id' | 'rationale_ciphertext'>,
  rationaleRowId = row.id,
): string {
  if (!row.rationale_ciphertext) throw new Error('Decision rationale missing')
  return decryptSecret(row.rationale_ciphertext, `copyright-decision-rationale:${rationaleRowId}`)
}

/** Pauses real case purge on its legal-write notice lock while an MCP audit attempt races it. */
export async function runCopyrightMcpAuditDuringPurgeLock(input: {
  noticeId: string
  purge: () => Promise<boolean | 'more'>
  audit: () => Promise<unknown>
}): Promise<{ purged: boolean | 'more'; conflict: unknown }> {
  const lockAcquired = Promise.withResolvers<void>()
  const releasePurge = Promise.withResolvers<void>()
  let hooked = false
  const realBegin = psql.beginBoundedTransaction
  const spy = vi.spyOn(psql, 'beginBoundedTransaction').mockImplementation(async options => {
    const transaction = await realBegin(options)
    return new Proxy(transaction, {
      async apply(target, receiver, args: Parameters<QueryExecutor>) {
        const result = await Reflect.apply(target, receiver, args)
        const [statement, parameters] = args
        const text = typeof statement === 'string' ? statement : statement.text
        const values = typeof statement === 'string' ? (parameters ?? []) : statement.values
        if (
          !hooked &&
          text.includes('/* lockCopyrightNoticeForLegalWrite */') &&
          values.flat().includes(input.noticeId)
        ) {
          hooked = true
          lockAcquired.resolve()
          await releasePurge.promise
        }
        return result
      },
    })
  })
  const purge = input.purge()
  void purge
    .then(outcome => {
      if (!hooked) lockAcquired.reject(new Error(`Purge exited before lock: ${String(outcome)}`))
    })
    .catch((err: unknown) => {
      if (!hooked) lockAcquired.reject(err)
    })
  let conflict: unknown
  let securityWritten!: () => void
  const securityWrite = new Promise<void>(resolve => {
    securityWritten = resolve
  })
  await runWithCapturedQueries(async ({ subscribe }) => {
    const unsubscribe = subscribe(event => {
      if (event.status === 'fulfilled' && event.text.includes('/* recordMcpCallAudit */'))
        securityWritten()
    })
    try {
      await lockAcquired.promise
      const auditOutcome = input
        .audit()
        .then(() => undefined)
        .catch((err: unknown) => err)
      await securityWrite
      releasePurge.resolve()
      await purge
      conflict = await auditOutcome
    } finally {
      releasePurge.resolve()
      await purge.catch(() => {})
      spy.mockRestore()
      unsubscribe()
    }
  })
  return { purged: await purge, conflict }
}
