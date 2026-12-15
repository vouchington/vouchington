import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { withTestOwnedPostgresWait } from './postgres-client-lock-observer.mts'
import { copyrightAppealRecommendations } from '../services/copyright-notices/appeal-recommendations.mts'
import { appendCopyrightSubmissionGuidance } from '../services/copyright-notices/submission-guidance.mts'
import { appendCopyrightEmailIntakeRecommendation } from '../services/copyright-notices/email-recommendations.mts'
import { getTestPostgresBackendProcessId } from './postgres-lock-wait.mts'

/** Holds erasure's notice lock until a linked email writer waits, then commits its marker. */
export async function writeLateCopyrightEmailAfterRetentionMarker(
  noticeId: string,
  input: Parameters<typeof appendCopyrightEmailIntakeRecommendation>[0],
): Promise<boolean> {
  return writeAfterRetentionMarker(
    noticeId,
    'appendCopyrightEmailIntakeRecommendation:lockNotice',
    () => appendCopyrightEmailIntakeRecommendation(input),
  )
}

/** Exercise guidance arriving while erasure holds its parent notice lock. */
export async function writeLateCopyrightGuidanceAfterRetentionMarker(
  noticeId: string,
  input: Parameters<typeof appendCopyrightSubmissionGuidance>[0],
): Promise<boolean> {
  return writeAfterRetentionMarker(noticeId, 'appendCopyrightSubmissionGuidance:lockNotice', () =>
    appendCopyrightSubmissionGuidance(input),
  )
}

/** Exercise appeal recommendation arriving while erasure holds its parent notice lock. */
export async function writeLateCopyrightAppealAfterRetentionMarker(
  noticeId: string,
  input: Parameters<typeof copyrightAppealRecommendations.append>[0],
): Promise<boolean> {
  return writeAfterRetentionMarker(noticeId, 'appendCopyrightAppealRecommendation:lockNotice', () =>
    copyrightAppealRecommendations.append(input),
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
