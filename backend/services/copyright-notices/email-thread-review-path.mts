import type { TransactionQuery } from '@data-stores/psql/types'
import assert from 'http-assert'
import sql, { type SQLStatement } from 'sql-template-strings'
import { getCopyrightEmailThreadGraphMaxRows } from './config.mts'

export type CopyrightEmailReviewPath =
  | 'matched_thread'
  | 'duplicate_message_id'
  | 'ancestor_notice_conflict'
  | 'unresolved_thread'
  | 'initial'

/**
 * Precedence is linked thread, then a duplicated Message-ID, then ancestors on different
 * cases, then a reply that is still waiting, then a new email. The two computed reasons
 * apply only while the intake has no notice link.
 */
export function copyrightEmailReviewPath(row: {
  link_kind: 'initial' | 'thread' | null
  has_duplicate_message_id: boolean
  has_ancestor_notice_conflict: boolean
  has_reply_reference: boolean
}): CopyrightEmailReviewPath {
  if (row.link_kind === 'thread') return 'matched_thread'
  if (row.link_kind === 'initial') return 'initial'
  if (row.link_kind === null && row.has_duplicate_message_id) return 'duplicate_message_id'
  if (row.link_kind === null && row.has_ancestor_notice_conflict) return 'ancestor_notice_conflict'
  if (row.has_reply_reference) return 'unresolved_thread'
  return 'initial'
}

/** Correlated to the outer `intake` row. One token lookup, not a scan of every reference. */
export function copyrightEmailDuplicateMessageIdSql(): SQLStatement {
  return sql`EXISTS (
    SELECT 1 FROM copyright_notice_email_thread_references own_reference
    WHERE own_reference.copyright_notice_email_intake_id = intake.id
      AND own_reference.reference_kind IN ('message_id', 'in_reply_to', 'references')
      AND EXISTS (
        SELECT 1
        FROM copyright_notice_email_thread_references first_claimant
        JOIN copyright_notice_email_thread_references second_claimant
          ON second_claimant.token_id = first_claimant.token_id
         AND second_claimant.reference_kind = 'message_id'
         AND second_claimant.copyright_notice_email_intake_id <> first_claimant.copyright_notice_email_intake_id
        WHERE first_claimant.token_id = own_reference.token_id
          AND first_claimant.reference_kind = 'message_id'
          AND fn_copyright_email_has_live_source(first_claimant.copyright_notice_email_intake_id)
          AND fn_copyright_email_has_live_source(second_claimant.copyright_notice_email_intake_id)
      )
  )`
}

/** Correlated, capped ancestor walk for the outer `intake` row. Overflow stays unresolved. */
export function copyrightEmailAncestorNoticeConflictSql(maxRows: number): SQLStatement {
  return sql`(
    WITH RECURSIVE reached(reply_id, ancestor_id) AS (
      SELECT intake.id, intake.id
      UNION
      SELECT edge.reply_message_intake_receipt_id, edge.ancestor_message_intake_receipt_id
      FROM reached child
      JOIN LATERAL (
        SELECT reply_message_intake_receipt_id, ancestor_message_intake_receipt_id
        FROM copyright_notice_email_message_ancestors
        WHERE reply_message_intake_receipt_id = child.ancestor_id
        ORDER BY ancestor_message_intake_receipt_id
        LIMIT ${maxRows + 1}
      ) edge ON true
    ), bounded AS MATERIALIZED (
      SELECT reply_id, ancestor_id FROM reached LIMIT ${maxRows + 2}
    )
    SELECT CASE WHEN (
      SELECT count(DISTINCT ancestor_id) + count(*) - 1 FROM bounded
    ) > ${maxRows} THEN false ELSE (
      -- Any retired ancestor already means conflict, so count notice IDs without a second link walk.
      SELECT count(DISTINCT link.copyright_notice_id) > 1
        OR COALESCE(bool_or(EXISTS (
          SELECT 1 FROM copyright_notice_thread_retention_activities retirement
          WHERE retirement.copyright_notice_id = link.copyright_notice_id
            AND retirement.retired_before_intake_bound > bounded.ancestor_id
        )), false)
      FROM bounded
      JOIN LATERAL (
        SELECT copyright_notice_id
        FROM copyright_notice_email_intake_notice_links
        WHERE live_intake_id = bounded.ancestor_id
          AND fn_copyright_email_has_live_source(live_intake_id)
        LIMIT 1
      ) link ON true
    ) END
  )`
}

export function copyrightEmailReplyReferenceSql(): SQLStatement {
  return sql`EXISTS (
    SELECT 1 FROM copyright_notice_email_thread_references reference
    WHERE reference.copyright_notice_email_intake_id = intake.id
      AND reference.reference_kind IN ('in_reply_to', 'references')
  )`
}

/** True when one In-Reply-To or References token is a Message-ID claimed by two or more intakes. */
export function copyrightEmailReferencedTokenIsAmbiguousSql(intakeId: SQLStatement): SQLStatement {
  const query = sql`EXISTS (
    SELECT 1
    FROM copyright_notice_email_thread_references reference
    JOIN copyright_notice_email_thread_references first_claimant
      ON first_claimant.token_id = reference.token_id
     AND first_claimant.reference_kind = 'message_id'
    JOIN copyright_notice_email_thread_references second_claimant
      ON second_claimant.token_id = reference.token_id
     AND second_claimant.reference_kind = 'message_id'
     AND second_claimant.copyright_notice_email_intake_id <> first_claimant.copyright_notice_email_intake_id
    WHERE reference.reference_kind IN ('in_reply_to', 'references')
      AND fn_copyright_email_has_live_source(first_claimant.copyright_notice_email_intake_id)
      AND fn_copyright_email_has_live_source(second_claimant.copyright_notice_email_intake_id)
      AND reference.copyright_notice_email_intake_id = `
  query.append(intakeId)
  query.append(sql`
      AND NOT EXISTS (
        SELECT 1
        FROM copyright_notice_email_message_ancestors existing_edge
        JOIN copyright_notice_email_thread_references recorded_parent
          ON recorded_parent.copyright_notice_email_intake_id = existing_edge.ancestor_message_intake_receipt_id
         AND recorded_parent.token_id = reference.token_id
         AND recorded_parent.reference_kind = 'message_id'
        WHERE existing_edge.reply_message_intake_receipt_id = reference.copyright_notice_email_intake_id
          AND fn_copyright_email_has_live_source(existing_edge.ancestor_live_intake_id)
          AND NOT EXISTS (
            SELECT 1
            FROM unnest(ARRAY[
              existing_edge.reply_message_intake_receipt_id,
              existing_edge.ancestor_message_intake_receipt_id
            ]) endpoint(intake_id)
            JOIN copyright_notice_email_intake_notice_links endpoint_link
              ON endpoint_link.copyright_notice_email_intake_receipt_id = endpoint.intake_id
            JOIN copyright_notice_thread_retention_activities retirement
              ON retirement.copyright_notice_id = endpoint_link.copyright_notice_id
            WHERE retirement.retired_before_intake_bound > endpoint.intake_id
          )
      )
  )`)
  return query
}

/** A pending reply with its own duplicated Message-ID cannot gain a new automatic case link. */
export function copyrightEmailOwnMessageIdIsAmbiguousSql(intakeId: SQLStatement): SQLStatement {
  const query = sql`EXISTS (
    SELECT 1
    FROM copyright_notice_email_thread_references own_reference
    JOIN copyright_notice_email_thread_references other_claimant
      ON other_claimant.token_id = own_reference.token_id
     AND other_claimant.reference_kind = 'message_id'
     AND other_claimant.copyright_notice_email_intake_id <> own_reference.copyright_notice_email_intake_id
    WHERE own_reference.reference_kind = 'message_id'
      AND own_reference.copyright_notice_email_intake_id = `
  query.append(intakeId)
  query.append(sql`)`)
  return query
}

/** A reply still waiting for one root case. Duplicate and conflicting intakes are reviewable. */
export async function assertCopyrightEmailUnresolvedReply(
  transaction: TransactionQuery,
  intakeId: string,
): Promise<void> {
  const maxGraphRows = await getCopyrightEmailThreadGraphMaxRows()
  const query = sql`/* assertCopyrightEmailUnresolvedReply */
    SELECT 1 FROM copyright_notice_email_intakes intake
    WHERE intake.id = ${intakeId}
      AND NOT EXISTS (
        SELECT 1 FROM copyright_notice_email_intake_notice_links link
        WHERE link.copyright_notice_email_intake_receipt_id = intake.id AND link.link_kind = 'thread'
      )
      AND `
  query.append(copyrightEmailReplyReferenceSql())
  query.append(sql` AND NOT `)
  query.append(copyrightEmailDuplicateMessageIdSql())
  query.append(sql` AND NOT `)
  query.append(copyrightEmailAncestorNoticeConflictSql(maxGraphRows))
  query.append(sql` LIMIT 1`)
  const { rows } = await transaction(query)
  assert(!rows[0], 409, 'Unresolved reply email must wait for its root case')
}
