import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'

const auditCommentPattern = String.raw`\maudit (logs?|trails?|histor(y|ies)|ledgers?|records?)\M`

/** `candidates` are extra (name, comment) pairs judged by the same predicate as real tables. */
export async function getHistoryTablesWithoutRetentionComments(
  candidates: readonly { tableName: string; tableComment: string }[] = [],
) {
  const { rows } = await read<{ table_name: string; table_comment: string | null }>(
    `/* getHistoryTablesWithoutRetentionComments */
      WITH tables AS (
        SELECT table_row.relname AS table_name, obj_description(table_row.oid, 'pg_class') AS table_comment
        FROM pg_class table_row JOIN pg_namespace namespace ON namespace.oid = table_row.relnamespace
        WHERE namespace.nspname = 'public' AND table_row.relkind IN ('r', 'p')
          AND NOT table_row.relispartition
        UNION ALL
        SELECT * FROM unnest($2::text[], $3::text[]) AS candidate(table_name, table_comment)
      )
      SELECT table_name, table_comment FROM tables
      WHERE (table_name ~ '_(changes|revisions|attempts)$|(^|_)audit(_|$)'
          OR table_name IN ('oauth_authorization_server_events', 'oauth_native_session_token_mints')
          OR table_comment ~* $1)`,
    [
      auditCommentPattern,
      candidates.map(candidate => candidate.tableName),
      candidates.map(candidate => candidate.tableComment),
    ],
  )
  return rows
    .flatMap(({ table_name, table_comment }) =>
      table_comment &&
      /^Retention window:[ \t]*\S/im.test(table_comment) &&
      /^Retention owner:[ \t]*\S/im.test(table_comment)
        ? []
        : [table_name],
    )
    .toSorted()
}

export async function getHistoryTablesWithoutMutationGuards() {
  const { rows } = await read<{ table_name: string }>(
    `/* getHistoryTablesWithoutMutationGuards */
      SELECT table_row.relname AS table_name
      FROM pg_class table_row JOIN pg_namespace namespace ON namespace.oid = table_row.relnamespace
      WHERE namespace.nspname = 'public' AND table_row.relkind IN ('r', 'p')
        AND table_row.relname ~ '_(changes|revisions)$'
        AND NOT table_row.relispartition
        AND NOT EXISTS (
          SELECT 1 FROM pg_trigger trigger_row JOIN pg_proc function_row ON function_row.oid = trigger_row.tgfoid
          WHERE trigger_row.tgrelid = table_row.oid AND NOT trigger_row.tgisinternal
            AND (function_row.proname = 'fn_reject_mutation'
              OR (table_row.relname = 'copyright_notice_lifecycle_changes'
                AND function_row.proname = 'fn_reject_copyright_notice_immutable_evidence')
              OR (table_row.relname = 'media_delivery_registry_changes'
                AND function_row.proname = 'fn_reject_media_delivery_registry_change_retention'))
            AND (trigger_row.tgtype::integer & 26) = 26
        ) ORDER BY table_row.relname
    `,
  )
  return rows
}

export async function getHistoryActorContracts() {
  const { rows } = await read<{
    table_name: string
    actor_column: string
    target: string
    deletion: string
    ensured: boolean
  }>(
    `/* getHistoryActorContracts */
      SELECT table_row.relname AS table_name, column_row.attname AS actor_column,
        target.relname AS target, constraint_row.confdeltype AS deletion,
        EXISTS (SELECT 1 FROM pg_trigger trigger_row JOIN pg_proc function_row ON function_row.oid = trigger_row.tgfoid
          WHERE trigger_row.tgrelid = table_row.oid AND NOT trigger_row.tgisinternal
            AND function_row.proname = 'fn_ensure_retained_actor_identity'
            AND (trigger_row.tgtype::integer & 6) = 6) AS ensured
      FROM pg_class table_row JOIN pg_namespace namespace ON namespace.oid = table_row.relnamespace
      JOIN pg_attribute column_row ON column_row.attrelid = table_row.oid
        AND column_row.attname IN ('changed_by_id', 'revised_by_id') AND NOT column_row.attisdropped
      JOIN pg_constraint constraint_row ON constraint_row.conrelid = table_row.oid
        AND constraint_row.contype = 'f' AND constraint_row.conkey = ARRAY[column_row.attnum]::smallint[]
      JOIN pg_class target ON target.oid = constraint_row.confrelid
      WHERE namespace.nspname = 'public' AND table_row.relname ~ '_(changes|revisions)$'
        AND NOT table_row.relispartition ORDER BY table_row.relname
    `,
  )
  return rows
}

export async function getForeignKeysIntoRetiringHistory() {
  const { rows } = await read<{ constraint_name: string }>(sql`
    /* getForeignKeysIntoRetiringHistory */
    SELECT conname AS constraint_name
    FROM pg_constraint
    WHERE contype = 'f' AND confrelid IN (
      'membership_changes'::regclass,
      'review_dispute_lifecycle_changes'::regclass,
      'moderation_appeal_lifecycle_changes'::regclass,
      'media_delivery_registry_changes'::regclass
    )
    ORDER BY conname
  `)
  return rows
}
