import { randomBytes, randomUUID } from 'node:crypto'
import { beginTransaction, read, write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'

type Token = { id: string; lookup_digest: string }

/** Commit the proof checkpoint after the owned case's original submissions were scanned. */
export async function seedCopyrightThreadProofAfterSubmissions(noticeId: string): Promise<void> {
  const { rowCount } = await write(sql`/* seedCopyrightThreadProofAfterSubmissions */
    UPDATE copyright_notice_operational_retention_cursors cursor
    SET cursor_legal_phase = 'incidents',
      cursor_legal_hold_generation = global.preservation_generation,
      cursor_case_party_generation = COALESCE(parties.generation, 0)
    FROM copyright_notice_retention_generations global
    LEFT JOIN copyright_notice_thread_party_generations parties
      ON parties.copyright_notice_id = ${noticeId}
    WHERE global.is_global AND cursor.kind = 'email_thread_references'
      AND cursor.cursor_record_id < ${noticeId} AND ${noticeId} < cursor.sweep_upper_bound_record_id
      AND cursor.cursor_legal_phase IS NULL`)
  if (rowCount !== 1) throw new Error('Expected the owned case thread cursor')
}

export async function readCopyrightThreadRetirementBound(noticeId: string): Promise<string | null> {
  const { rows } = await read<{ retired_before_intake_bound: string }>(sql`
    /* readCopyrightThreadRetirementBound */
    SELECT retired_before_intake_bound
    FROM copyright_notice_thread_retention_activities
    WHERE copyright_notice_id = ${noticeId}`)
  return rows[0]?.retired_before_intake_bound ?? null
}

/** Seed an owned token with its UUIDv7 creation time, leaving source identities untouched. */
export async function seedCopyrightThreadTokenAtForTest(input: {
  createdAt: Date
  intakeId?: string
  lookupDigest?: string
}): Promise<string> {
  const id = uuidv7({ msecs: input.createdAt.getTime() })
  const digest = input.lookupDigest ?? randomBytes(32).toString('hex')
  await write(sql`/* seedCopyrightThreadTokenAtForTest */
    INSERT INTO copyright_notice_email_thread_tokens (id, lookup_digest)
    VALUES (${id}, ${digest})`)
  if (input.intakeId)
    await write(sql`/* seedCopyrightThreadTokenReferenceAtForTest */
      INSERT INTO copyright_notice_email_thread_references (
        copyright_notice_email_intake_id, token_id, reference_kind
      ) VALUES (${input.intakeId}, ${id}, 'message_id')`)
  return id
}

/** Remove an owned orphan at one real query boundary to exercise the GC/ingestion race. */
export async function deleteCopyrightThreadTokenBeforeQueryForTest<T>(
  tokenId: string,
  annotation: string,
  work: (query: TransactionQuery) => Promise<T>,
): Promise<T> {
  await using transaction = await beginTransaction()
  let removed = false
  const query = new Proxy(transaction, {
    apply(target, thisArg, args) {
      const input = args[0] as string | { text: string }
      const text = typeof input === 'string' ? input : input.text
      if (removed || !text.includes(annotation)) return Reflect.apply(target, thisArg, args)
      removed = true
      return (async () => {
        await using deletion = await beginTransaction()
        await deletion(sql`/* deleteCopyrightThreadTokenBeforeQueryForTest:enable */
          SELECT set_config('app.copyright_operational_retention', 'on', true)`)
        await deletion(sql`/* deleteCopyrightThreadTokenBeforeQueryForTest */
          DELETE FROM copyright_notice_email_thread_tokens WHERE id = ${tokenId}`)
        await deletion.commit()
        return Reflect.apply(target, thisArg, args)
      })()
    },
  }) as TransactionQuery
  const result = await work(query)
  if (!removed) throw new Error(`Expected owned query ${annotation}`)
  await transaction.commit()
  return result
}

export async function readCopyrightThreadTokenForIntake(
  intakeId: string,
  kind: 'message_id' | 'matched',
): Promise<Token | null> {
  const statement =
    kind === 'matched'
      ? sql`/* readCopyrightThreadTokenForIntake:matched */
          SELECT token.id, token.lookup_digest
          FROM copyright_notice_email_intake_notice_links link
          JOIN copyright_notice_email_thread_tokens token ON token.id = link.matched_token_id
          WHERE link.copyright_notice_email_intake_id = ${intakeId}`
      : sql`/* readCopyrightThreadTokenForIntake:message */
          SELECT token.id, token.lookup_digest
          FROM copyright_notice_email_thread_references reference
          JOIN copyright_notice_email_thread_tokens token ON token.id = reference.token_id
          WHERE reference.copyright_notice_email_intake_id = ${intakeId}
            AND reference.reference_kind = 'message_id'`
  const { rows } = await read<Token>(statement)
  return rows[0] ?? null
}

export async function readCopyrightThreadTokenById(tokenId: string): Promise<Token | null> {
  const { rows } = await read<Token>(sql`/* readCopyrightThreadTokenById */
    SELECT id, lookup_digest FROM copyright_notice_email_thread_tokens WHERE id = ${tokenId}`)
  return rows[0] ?? null
}

export async function insertCopyrightThreadReferenceWithoutToken(intakeId: string): Promise<void> {
  await write(sql`/* insertCopyrightThreadReferenceWithoutToken */
    INSERT INTO copyright_notice_email_thread_references (
      copyright_notice_email_intake_id, token_id, reference_kind
    ) VALUES (${intakeId}, NULL, 'message_id')`)
}

export async function seedCopyrightThreadRetirement(
  noticeId: string,
  retiredBeforeIntakeId: string,
): Promise<void> {
  await write(sql`/* seedCopyrightThreadRetirement */
    INSERT INTO copyright_notice_thread_retention_activities
      (copyright_notice_id, last_activity_at, retired_before_intake_bound)
    VALUES (${noticeId}, CURRENT_TIMESTAMP, ${retiredBeforeIntakeId}::uuid)
    ON CONFLICT (copyright_notice_id) DO UPDATE SET
      retired_before_intake_bound = GREATEST(
        COALESCE(copyright_notice_thread_retention_activities.retired_before_intake_bound,
          EXCLUDED.retired_before_intake_bound),
        EXCLUDED.retired_before_intake_bound)`)
}

/** Adds a historical case party after a proof page without adding a lifecycle event. */
export async function seedCopyrightThreadPartySubmission(
  noticeId: string,
  submittedById: string,
): Promise<void> {
  await write(sql`/* seedCopyrightThreadPartySubmission */
    INSERT INTO copyright_notice_submissions
      (copyright_notice_id, submitted_by_id, kind, received_at, source_kind, body_ciphertext)
    VALUES (${noticeId}, ${submittedById}, 'supplement', ${new Date(0)},
      'signed_in_form', ${`v1:backdated-${randomUUID()}`})`)
}
