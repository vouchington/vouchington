import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'

type OperationalKind = 'guest_capabilities' | 'email_recommendation_outputs'

function offsetUuid(id: string, offset: bigint): string {
  const value = BigInt(`0x${id.replaceAll('-', '')}`) + offset
  if (value < 0n || value >= 1n << 128n) throw new Error('Invalid copyright cursor window')
  const hex = value.toString(16).padStart(32, '0')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-')
}

/** Constrains a real persisted pass to exactly the owned UUID or explicit owned interval. */
export async function positionCopyrightOperationalCursor(
  kind: OperationalKind,
  firstId: string,
  lastId = firstId,
): Promise<void> {
  const lower = offsetUuid(firstId, -1n)
  const upper = offsetUuid(lastId, 1n)
  if (lower >= upper) throw new Error('Invalid copyright cursor window order')
  await write(sql`/* positionCopyrightOperationalCursor */
    INSERT INTO copyright_notice_operational_retention_cursors
      (kind, cursor_record_id, sweep_upper_bound_record_id)
    VALUES (${kind}::copyright_notice_operational_retention_kinds,
      ${lower}::uuid, ${upper}::uuid)
    ON CONFLICT (kind) DO UPDATE SET
      cursor_record_id = EXCLUDED.cursor_record_id,
      sweep_upper_bound_record_id = EXCLUDED.sweep_upper_bound_record_id`)
}

export async function readCopyrightOperationalRow(id: string): Promise<boolean> {
  const { rows } = await read<{ id: string }>(sql`/* readCopyrightOperationalRow */
    SELECT id FROM copyright_notice_guest_capabilities WHERE id = ${id}`)
  return rows.length > 0
}
