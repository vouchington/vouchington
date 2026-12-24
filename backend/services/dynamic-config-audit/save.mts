import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

type Fields = Record<string, unknown>

export type DynamicConfigChange = {
  userId: string
  namespace: string
  /** Key of the row in `dynamic_configuration_values`. */
  key: string
  /** The row's fields when the change was prepared, and the fields that replace them. */
  saved: { before: Fields; after: Fields }
  /** What the history entry compares. */
  history: { before: Fields; after: Fields }
}

/**
 * Saves values and their history entry in one statement. Returns false, and writes neither, when
 * another change replaced the saved values first.
 */
export async function saveDynamicConfigChange({
  userId,
  namespace,
  key,
  saved,
  history,
}: DynamicConfigChange): Promise<boolean> {
  const { rowCount } = await write(sql`/* saveDynamicConfigChange */
    WITH saved AS (
      INSERT INTO dynamic_configuration_values AS current (configuration_key, fields)
      VALUES (${key}, ${JSON.stringify(saved.after)}::jsonb)
      ON CONFLICT (configuration_key) DO UPDATE
        SET fields = EXCLUDED.fields
        WHERE current.fields = ${JSON.stringify(saved.before)}::jsonb
      RETURNING configuration_key
    )
    INSERT INTO dynamic_configuration_revisions
      (configuration_key, revised_by_id, revision_type, changes)
    SELECT
      ${namespace}, ${userId}, 'update',
      fn_field_changes(${JSON.stringify(history.before)}::jsonb, ${JSON.stringify(history.after)}::jsonb)
    FROM saved
  `)
  return rowCount === 1
}
