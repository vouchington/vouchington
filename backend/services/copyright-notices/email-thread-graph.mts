import type { TransactionQuery } from '@data-stores/psql/types'
import { COPYRIGHT_EMAIL_THREAD_CHANGED } from '@modules/on-error/error-codes'
import createError from 'http-errors'
import sql from 'sql-template-strings'

export type CopyrightEmailThreadGraph = {
  intakeIds: string[]
  descendantIntakeIds: string[]
  edges: string[]
  observedRows: number
  overflow: boolean
}

type CopyrightEmailGraphTokens = { digests: string[]; overflow: boolean }

/** Bound reference and matched-link token membership before admitting automatic reply links. */
export async function readCopyrightEmailGraphTokens(
  transaction: TransactionQuery,
  intakeIds: readonly string[],
  maxRows: number,
): Promise<CopyrightEmailGraphTokens> {
  const { rows: references } = await transaction<{ lookup_digest: string }>(sql`
    /* readCopyrightEmailGraphTokens:references */
    SELECT token.lookup_digest
    FROM unnest(${[...intakeIds].toSorted()}::uuid[]) graph_intake(id)
    JOIN LATERAL (
      SELECT reference.token_id
      FROM copyright_notice_email_thread_references reference
      WHERE reference.copyright_notice_email_intake_id = graph_intake.id
        AND reference.token_id IS NOT NULL
      ORDER BY reference.token_id, reference.reference_kind
      LIMIT ${maxRows + 1}
    ) reference ON true
    JOIN copyright_notice_email_thread_tokens token ON token.id = reference.token_id
    LIMIT ${maxRows + 1}
  `)
  if (references.length > maxRows) return { digests: [], overflow: true }
  const { rows: matches } = await transaction<{ lookup_digest: string }>(sql`
    /* readCopyrightEmailGraphTokens:matchedLinks */
    SELECT token.lookup_digest
    FROM copyright_notice_email_intake_notice_links link
    JOIN copyright_notice_email_thread_tokens token ON token.id = link.matched_token_id
    WHERE link.copyright_notice_email_intake_id = ANY(${[...intakeIds]}::uuid[])
    ORDER BY link.copyright_notice_email_intake_id
    LIMIT ${maxRows + 1}
  `)
  const digests = [...new Set([...references, ...matches].map(row => row.lookup_digest))].toSorted()
  return { digests, overflow: matches.length > maxRows || digests.length > maxRows }
}

/** Read at most maxRows + 1 edge identities, then count distinct intakes and edges. */
export async function readCopyrightEmailThreadGraph(
  transaction: TransactionQuery,
  rootId: string,
  maxRows: number,
): Promise<CopyrightEmailThreadGraph> {
  const intakeIds = new Set([rootId])
  const descendants = new Set([rootId])
  const edges = new Set<string>()
  // The outer LIMIT consumes the recursive CTE incrementally. No aggregate or sort may sit
  // between it and the CTE: otherwise an over-cap graph could still be fully traversed.
  const { rows: outgoing } = await transaction<{ reply_id: string; ancestor_id: string }>(sql`
    /* readCopyrightEmailThreadGraph:outgoing */
    WITH RECURSIVE reached(reply_id, ancestor_id) AS (
      SELECT ${rootId}::uuid, ${rootId}::uuid
      UNION
      SELECT edge.reply_message_intake_receipt_id, edge.ancestor_message_intake_receipt_id
      FROM reached parent
      JOIN LATERAL (
        SELECT reply_message_intake_receipt_id, ancestor_message_intake_receipt_id
        FROM copyright_notice_email_message_ancestors
        WHERE ancestor_message_intake_receipt_id = parent.reply_id
        ORDER BY reply_message_intake_receipt_id
        LIMIT ${maxRows + 1}
      ) edge ON true
    )
    SELECT reply_id, ancestor_id FROM reached LIMIT ${maxRows + 1}
  `)
  for (const row of outgoing) {
    if (row.reply_id === rootId && row.ancestor_id === rootId) continue
    edges.add(`${row.reply_id}:${row.ancestor_id}`)
    intakeIds.add(row.reply_id)
    intakeIds.add(row.ancestor_id)
    descendants.add(row.reply_id)
    if (intakeIds.size + edges.size > maxRows) return snapshot(true)
  }

  // Follow every external ancestor, not just the first one. A parent's parent can belong to a
  // different notice even when the immediate parent belongs to this one.
  const { rows: incoming } = await transaction<{
    reply_id: string
    ancestor_id: string
    retired: boolean
  }>(sql`
    /* readCopyrightEmailThreadGraph:incoming */
    WITH RECURSIVE reached(reply_id, ancestor_id) AS (
      SELECT descendant.id, descendant.id
      FROM unnest(${[...descendants]}::uuid[]) descendant(id)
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
    )
    SELECT reply_id, ancestor_id, EXISTS (
      SELECT 1 FROM copyright_notice_email_intake_notice_links link
      JOIN copyright_notice_thread_retention_activities retirement
        ON retirement.copyright_notice_id = link.copyright_notice_id
      WHERE link.copyright_notice_email_intake_id = reached.ancestor_id
        AND retirement.retired_before_intake_bound > reached.ancestor_id
    ) AS retired
    FROM reached LIMIT ${maxRows + 1}
  `)
  for (const row of incoming) {
    if (row.retired) throw copyrightEmailThreadChangedError()
    if (row.reply_id === row.ancestor_id && descendants.has(row.reply_id)) continue
    edges.add(`${row.reply_id}:${row.ancestor_id}`)
    intakeIds.add(row.reply_id)
    intakeIds.add(row.ancestor_id)
    if (intakeIds.size + edges.size > maxRows) return snapshot(true)
  }
  return snapshot(false)

  function snapshot(overflow: boolean): CopyrightEmailThreadGraph {
    return {
      intakeIds: [...intakeIds].toSorted(),
      descendantIntakeIds: [...descendants].toSorted(),
      edges: [...edges].toSorted(),
      observedRows: intakeIds.size + edges.size,
      overflow,
    }
  }
}

export function copyrightEmailThreadChangedError(cause?: unknown) {
  // oxlint-disable-next-line no-mistakes/no-object-assign-error -- The HTTP error factory owns status and headers. Attach the structured response fields to that instance.
  return Object.assign(
    createError(409, 'Copyright email thread changed; retry staff approval', { cause }),
    {
      code: COPYRIGHT_EMAIL_THREAD_CHANGED,
    },
  )
}
