import { describe, expect, it, onTestFinished } from 'vitest'
import { v7 } from 'uuid'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { psqlQueueConfig } from '@queues/psql/enqueues/ordering-config'
import { psql } from '@queues/psql/queues'
import {
  COPYRIGHT_CASE_PURGE_JOB_NAME,
  copyrightCasePurgeJobId,
  getCopyrightCasePurgeJobOptions,
} from '@queues/psql/config'
import { useCopyrightCasePurgePageSize } from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import { admitCopyrightCasePurgePage } from './retention-case-purge-admission.mts'

describe('copyright purge admission', () => {
  const setPageSize = useCopyrightCasePurgePageSize()

  it('keeps the purge cursor when delayed PostgreSQL work reaches the configured queue cap', async () => {
    await setPageSize(1)
    onTestFinished(
      overrideDynamicConfigFieldsForTest(psqlQueueConfig, { copyright_case_purge_max_pending: 1 }),
    )
    const noticeId = v7()
    const blockerId = v7()
    onTestFinished(async () => {
      await (await psql.getJob(copyrightCasePurgeJobId(noticeId)))?.remove()
    })
    const blocker = await psql.add(
      COPYRIGHT_CASE_PURGE_JOB_NAME,
      { noticeId: blockerId },
      { ...getCopyrightCasePurgeJobOptions(blockerId), delay: 60_000 },
    )
    expect(blocker).not.toBeNull()
    onTestFinished(async () => {
      await blocker?.remove()
    })
    const cursor = {
      after: {
        jurisdiction: 'us_dmca' as const,
        lastLegalActivityAt: new Date().toISOString(),
        noticeId,
      },
    }

    await expect(admitCopyrightCasePurgePage(cursor)).resolves.toEqual({
      hasMore: true,
      next: cursor,
      admitted: 0,
      stalled: true,
    })
    expect(await psql.getJob(copyrightCasePurgeJobId(noticeId))).toBeNull()
  })
})
