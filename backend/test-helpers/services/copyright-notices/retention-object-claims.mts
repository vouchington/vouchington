import { write, type TransactionQuery } from '@data-stores/psql'
import { getTestPostgresBackendProcessId } from '../../postgres-lock-wait.mts'
import sql from 'sql-template-strings'

export async function boundClaimRace(query: TransactionQuery) {
  await query(sql`/* boundClaimRace */ SET LOCAL lock_timeout = '4s'`)
  await query(sql`/* boundClaimStatement */ SET LOCAL statement_timeout = '6s'`)
}

// Bypass the service upsert so only the insert trigger protects this reference.
export async function attachExistingEvidence(
  query: TransactionQuery,
  submissionId: string,
  key: string,
) {
  await query(sql`/* attachExistingEvidence */
    INSERT INTO copyright_notice_evidence_artifacts
      (copyright_notice_submission_id, storage_object_id, sha256, media_type_id, byte_size)
    SELECT ${submissionId}, o.id, a.sha256, a.media_type_id, a.byte_size
    FROM copyright_notice_storage_objects o
    JOIN copyright_notice_evidence_artifacts a ON a.storage_object_id = o.id
    WHERE o.storage_key = ${key} LIMIT 1`)
}

export async function readEvidenceClaims(keys: string[]) {
  const { rows } = await write<{
    claimed: boolean
    owner: string | null
    refs: number
  }>(sql`/* readEvidenceClaims */
    SELECT o.is_deletion_claimed AS claimed, o.case_purge_key AS owner,
      (SELECT count(*)::int FROM copyright_notice_evidence_artifacts a WHERE a.storage_object_id = o.id)
      + (SELECT count(*)::int FROM copyright_notice_email_intakes i WHERE i.raw_storage_object_id = o.id) AS refs
    FROM copyright_notice_storage_objects o WHERE o.storage_key = ANY(${keys})
    ORDER BY o.id`)
  return rows
}

/** Hold the first batch open until the other purge either finishes its first
 * batch on a different object or queues behind the same first UUID. */
export async function overlapClaimBatches<T extends TransactionQuery>(left: T, right: T) {
  const rightPid = await getTestPostgresBackendProcessId(right)
  const startRight = Promise.withResolvers<T>()
  const deadline = AbortSignal.timeout(2500)
  deadline.addEventListener(
    'abort',
    () => {
      startRight.reject(new Error('Left purge did not finish its first batch'))
    },
    { once: true },
  )
  let rightReady = false

  const firstRight = afterFirstClaim(right, () => {
    rightReady = true
  })
  const firstLeft = afterFirstClaim(left, async () => {
    startRight.resolve(firstRight)
    while (!deadline.aborted) {
      if (rightReady) return
      const { rows } = await left<{ blocked: boolean }>(sql`/* observeClaimBatchWait */
        SELECT pg_backend_pid() = ANY(pg_blocking_pids(${rightPid})) AS blocked`)
      if (rows[0]?.blocked) return
    }
    throw new Error('Right purge did not reach its first batch')
  })
  return { left: firstLeft, right: startRight.promise }
}

function afterFirstClaim<T extends TransactionQuery>(
  query: T,
  pause: () => void | Promise<void>,
): T {
  let first = true
  return new Proxy(query, {
    async apply(target, receiver, args: Parameters<TransactionQuery>) {
      const [input] = args
      const text = typeof input === 'string' ? input : input.text
      const result = await Reflect.apply(target, receiver, args)
      if (first && text.includes('/* claimCopyrightCaseObjects */')) {
        first = false
        await pause()
      }
      return result
    },
  })
}
