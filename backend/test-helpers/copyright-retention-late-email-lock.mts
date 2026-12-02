import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { withTestOwnedPostgresWait } from './postgres-client-lock-observer.mts'
import { appendCopyrightSubmissionGuidance } from '../services/copyright-notices/submission-guidance.mts'
import { getTestPostgresBackendProcessId } from './postgres-lock-wait.mts'

/** Exercise guidance arriving while erasure holds its parent notice lock. */
export async function writeLateCopyrightGuidanceAfterRetentionMarker(
  noticeId: string,
  input: Parameters<typeof appendCopyrightSubmissionGuidance>[0],
): Promise<void> {
  await writeAfterRetentionMarker(noticeId, 'appendCopyrightSubmissionGuidance:lockNotice', () =>
    appendCopyrightSubmissionGuidance(input),
  )
}

async function writeAfterRetentionMarker<Result>(
  noticeId: string,
  queryMarker: string,
  write: () => Promise<Result>,
): Promise<Result> {
  await using holder = await beginTransaction()
  const holderPid = await getTestPostgresBackendProcessId(holder)
  await holder(sql`/* testLateCopyrightEmail:holdNotice */
    SELECT id FROM copyright_notices WHERE id = ${noticeId} FOR UPDATE`)
  return await withTestOwnedPostgresWait(
    {
      holderProcessId: holderPid,
      pool: 'write',
      lock: { kind: 'transaction' },
      queryMarker,
      releaseHolder: () => holder[Symbol.asyncDispose](),
    },
    async waitForLock => {
      const lateWrite = write()
      await waitForLock(lateWrite)
      await holder(sql`/* testLateCopyrightEmail:fact */
        UPDATE copyright_notices SET evidence_erased_at = clock_timestamp()
        WHERE id = ${noticeId}`)
      await holder.commit()
      return lateWrite
    },
  )
}
