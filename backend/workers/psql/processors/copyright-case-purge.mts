import type { CopyrightCasePurgeJobData } from '@queues/psql/types'
import { purgeCopyrightCase } from '@services/copyright-notices/retention-case-purge-page'
import type { Job } from 'glide-mq'

/** A failed transaction retries the whole case through the job's native retry policy. */
export async function processCopyrightCasePurge(
  job: Pick<Job<CopyrightCasePurgeJobData>, 'data' | 'moveToDelayed'>,
  now = new Date(),
) {
  const result = await purgeCopyrightCase(job.data.noticeId, now)
  // The committed claims are the cursor. Yield the active identity instead of adding a duplicate.
  if (result === 'more') return job.moveToDelayed(Date.now())
  return result
}
