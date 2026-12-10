import { randomInt } from 'node:crypto'
import type { TransactionQuery } from '@data-stores/psql'
import { encryptSecret } from '@modules/token-secrets'
import { v7 } from 'uuid'

/** Seeds one case attempt and two account attempts at adjacent UUIDv7 keys. */
export async function prepareCopyrightRationalePreservationPage(
  query: TransactionQuery,
  actorId: string,
) {
  const oldAt = new Date(Date.UTC(2000, 0, 1) + randomInt(0, 365 * 86_400_000))
  // Reserve adjacent low nibbles under one random UUIDv7 prefix: no shared row can fall
  // between the owned page, its lookahead, and its exclusive predecessor cursor.
  const cursorId = `${v7({ msecs: oldAt.getTime() }).slice(0, -1)}0`
  const ids = [1, 2, 3].map(offset => `${cursorId.slice(0, -1)}${offset.toString(16)}`) as [
    string,
    string,
    string,
  ]
  const { rows: notices } = await query<{ id: string }>(
    `/* seedRationalePreservationCase */ INSERT INTO copyright_notices
     (jurisdiction, legal_basis, received_at, claimant_contact_ciphertext, work_description, policy_version)
     VALUES ('eu_dsa', 'copyright', $1, 'contact', 'synthetic work', 'test') RETURNING id`,
    [oldAt],
  )
  await query(
    `/* seedRationalePreservationAttempts */ INSERT INTO copyright_decision_rationales
     (id, copyright_notice_id, account_user_id, recorded_by_id, tool_name, rationale_ciphertext)
     SELECT id, notice_id, account_id, $3, 'replay_copyright_intent', ciphertext
     FROM unnest($1::uuid[], $2::uuid[], $4::uuid[], $5::text[]) item(id, notice_id, account_id, ciphertext)`,
    [
      ids,
      [notices[0]!.id, null, null],
      actorId,
      [null, actorId, actorId],
      ids.map(id => encryptSecret('Retained rationale', `copyright-decision-rationale:${id}`)),
    ],
  )
  // The caller rolls back this cursor change, preserving dirty shared progress.
  await query(
    `/* scopeRationalePreservationPage */ INSERT INTO security_retention_cleanup_cursors
     (source, cursor_at, cursor_id)
     SELECT 'copyright_rationales_attempts', created_at, $1::uuid
     FROM copyright_decision_rationales WHERE id = $2::uuid
     ON CONFLICT (source) DO UPDATE
     SET cursor_id = EXCLUDED.cursor_id, cursor_at = EXCLUDED.cursor_at`,
    [cursorId, ids[0]],
  )
  return ids
}

export async function readCopyrightRationalePreservationPage(
  query: TransactionQuery,
  ids: string[],
) {
  const { rows } = await query<{ id: string; rationale_ciphertext: string }>(
    `/* readRationalePreservationPage */ SELECT id, rationale_ciphertext
     FROM copyright_decision_rationales WHERE id = ANY($1::uuid[]) ORDER BY id`,
    [ids],
  )
  return rows
}
