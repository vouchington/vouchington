import { read, write, type TransactionQuery } from '../data-stores/psql/index.mts'
import { decryptSecret, encryptSecret } from '../modules/token-secrets/index.mts'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'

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

/** Read the persisted erasure marker without the private aggregate's intentional projection. */
export async function readTestCopyrightNoticeEvidenceErasedAt(
  noticeId: string,
): Promise<Date | null> {
  const { rows } = await read<{
    evidence_erased_at: Date | null
  }>(sql`/* readTestCopyrightNoticeEvidenceErasedAt */
    SELECT evidence_erased_at FROM copyright_notices WHERE id = ${noticeId}`)
  return rows[0]?.evidence_erased_at ?? null
}
