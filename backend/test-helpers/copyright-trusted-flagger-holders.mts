import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { getTestPostgresBackendProcessId } from './postgres-lock-wait.mts'

/** An open transaction that holds a trusted flagger row, as an append or a purge would. */
export async function holdTestCopyrightTrustedFlaggerRow(
  flaggerId: string,
  mode: 'share' | 'no-key-update',
) {
  const holder = await beginTransaction()
  const processId = await getTestPostgresBackendProcessId(holder)
  await holder(
    mode === 'share'
      ? sql`/* testTrustedFlaggerHolder:share */
          SELECT id FROM copyright_trusted_flaggers WHERE id = ${flaggerId} FOR SHARE`
      : sql`/* testTrustedFlaggerHolder:noKeyUpdate */
          SELECT id FROM copyright_trusted_flaggers WHERE id = ${flaggerId} FOR NO KEY UPDATE`,
  )
  return {
    processId,
    commit: () => holder.commit(),
    release: () => holder[Symbol.asyncDispose](),
    /** Insert an uncommitted change by `changedById`; it becomes visible on `commit`. */
    async appendChange(
      previousChangeId: string,
      changeType: 'suspended' | 'reinstated' | 'revoked',
      changedById: string,
    ): Promise<string> {
      const { rows } = await holder<{ id: string }>(sql`/* testTrustedFlaggerHolder:append */
        INSERT INTO copyright_trusted_flagger_changes (
          copyright_trusted_flagger_id, previous_copyright_trusted_flagger_change_id,
          change_type, changed_by_id, reason
        ) VALUES (${flaggerId}, ${previousChangeId}, ${changeType}, ${changedById}, 'Retention fixture')
        RETURNING id`)
      return rows[0]!.id
    },
  }
}
