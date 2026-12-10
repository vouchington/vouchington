import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'

type OperationalKind = 'form_screening_attempts' | 'guest_capabilities'

function operationalTable(kind: OperationalKind): string {
  switch (kind) {
    case 'form_screening_attempts':
      return 'copyright_notice_form_screening_attempts'
    case 'guest_capabilities':
      return 'copyright_notice_guest_capabilities'
    default:
      throw new Error(`Unknown copyright operational kind: ${String(kind)}`)
  }
}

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

export async function seedCopyrightFormScreeningAttemptPair(
  intakeId: string,
  options: { priorTerminalAt?: Date } = {},
): Promise<{
  priorId: string
  latestId: string
}> {
  const { rows: numbers } = await read<{
    next_number: number
  }>(sql`/* nextTestCopyrightScreeningNumber */
    SELECT COALESCE(MAX(attempt_number), 0) + 1 AS next_number
    FROM copyright_notice_form_screening_attempts
    WHERE copyright_notice_form_intake_id = ${intakeId}`)
  const priorNumber = numbers[0]!.next_number
  const priorTerminalAt = options.priorTerminalAt ?? new Date()
  const { rows } = await write<{ id: string }>(sql`/* seedCopyrightFormScreeningAttemptPair */
    INSERT INTO copyright_notice_form_screening_attempts
      (copyright_notice_form_intake_id, attempt_number, started_at, failed_at)
    VALUES (${intakeId}, ${priorNumber}, LEAST(CURRENT_TIMESTAMP, ${priorTerminalAt}), ${priorTerminalAt}),
      (${intakeId}, ${priorNumber + 1}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id`)
  return { priorId: rows[0]!.id, latestId: rows[1]!.id }
}

export async function readCopyrightOperationalRow(
  kind: OperationalKind,
  id: string,
): Promise<boolean> {
  const { rows } = await read<{ id: string }>(
    sql`/* readCopyrightOperationalRow */ SELECT id FROM `
      .append(operationalTable(kind))
      .append(sql` WHERE id = ${id}`),
  )
  return rows.length > 0
}
