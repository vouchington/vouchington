import { beginTransaction } from '@data-stores/psql'
import { describe, expect, it } from 'vitest'
import { readTestCopyrightCachePurges } from '@voucha/test-helpers/copyright-cache-purges'
import { useAutomaticProvisionalWithholding } from '@voucha/test-helpers/services/copyright-notices/automatic-withholding'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import { createRetentionEmailCase } from '@voucha/test-helpers/services/copyright-notices/retention-email-case'
import {
  publishCopyrightCasePurgeCoverage,
  readCopyrightCasePurgeFixture,
  settleCopyrightCasePurgeFixtureActions,
} from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import {
  insertCopyrightCachePurgeInTransaction,
  runCopyrightCachePurge,
} from './action-delivery-cache-purge.mts'
import { purgeCopyrightCase } from './retention-case-purge-page.mts'

const PURGE_NOW = new Date('2100-01-01T12:00:00.000Z')

describe('copyright case purge with an owed cache purge', () => {
  useAutomaticProvisionalWithholding()
  const bucket = useCopyrightEvidenceBucket()

  // no-mistakes-timeout-reason: a reviewed email case and its bounded PostgreSQL and S3 pages
  it('keeps the case until the owed purge succeeds', async () => {
    const entry = await createRetentionEmailCase()
    await settleCopyrightCasePurgeFixtureActions(entry.noticeId)
    await publishCopyrightCasePurgeCoverage(entry.noticeId)
    for (const key of entry.evidenceKeys) await bucket.put(key)
    const aggregate = await getCopyrightNoticePrivateAggregate(entry.noticeId)
    const intentId = aggregate!.actionIntents[0]!.id
    await using transaction = await beginTransaction()
    await insertCopyrightCachePurgeInTransaction({ intentId, isLegalRemoval: true }, transaction)
    await transaction.commit()
    const [owed] = await readTestCopyrightCachePurges(intentId)

    await expect(purgeCopyrightCase(entry.noticeId, PURGE_NOW)).resolves.toBe(false)
    await expect(readCopyrightCasePurgeFixture(entry.noticeId)).resolves.toMatchObject({
      live: true,
    })

    await expect(runCopyrightCachePurge(owed!.id)).resolves.toBe(true)
    await expect(purgeCopyrightCase(entry.noticeId, PURGE_NOW)).resolves.not.toBe(false)
  }, 30_000)
})
