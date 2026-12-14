import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { useAutomaticProvisionalWithholding } from '@voucha/test-helpers/services/copyright-notices/automatic-withholding'
import { createRetentionEmailCase } from '@voucha/test-helpers/services/copyright-notices/retention-email-case'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import {
  addRetentionArtifact,
  createRetentionMinimalCase,
} from '@voucha/test-helpers/services/copyright-notices/retention-minimal-case'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import {
  publishCopyrightCasePurgeCoverage,
  readCopyrightCasePurgeFixture,
  readCopyrightCasePurgeFixtureObject,
  settleCopyrightCasePurgeFixtureActions,
  useCopyrightCasePurgePageSize,
} from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import { purgeCopyrightCase } from './retention-case-purge-page.mts'

const PURGE_NOW = new Date('2100-01-01T12:00:00.000Z')

async function assertSharedObjectDeleted(key: string, count: number): Promise<void> {
  expect(count).toBe(0)
  expect(await readCopyrightCasePurgeFixtureObject(key)).toBeNull()
}

async function assertKeyReused(key: string): Promise<void> {
  const freshCase = await createRetentionMinimalCase()
  await addRetentionArtifact(freshCase.submissionId, key)
  expect(await readCopyrightCasePurgeFixtureObject(key)).toMatchObject({ claimed: false })
}

describe('copyright case purge shared evidence ownership', () => {
  useAutomaticProvisionalWithholding()
  const bucket = useCopyrightEvidenceBucket()
  const setPageSize = useCopyrightCasePurgePageSize()

  // no-mistakes-timeout-reason: two reviewed email cases and their bounded PostgreSQL and S3 pages
  it('keeps a shared object until both cases are purged', async () => {
    const pageSize = 2
    await setPageSize(pageSize)
    const sharedKey = `copyright-inbound/${randomUUID()}.pdf`
    const [first, second] = await Promise.all([
      createRetentionEmailCase(),
      createRetentionEmailCase(),
    ])
    for (const entry of [first, second]) {
      const aggregate = await getCopyrightNoticePrivateAggregate(entry.noticeId)
      const submissionId = aggregate?.submissions[0]?.id
      if (!submissionId) throw new Error('Email purge fixture submission is missing')
      await settleCopyrightCasePurgeFixtureActions(entry.noticeId)
      await publishCopyrightCasePurgeCoverage(entry.noticeId)
      for (const key of entry.evidenceKeys) await bucket.put(key)
      await addRetentionArtifact(submissionId, sharedKey)
    }
    await bucket.put(sharedKey, { versions: 3, deleteMarker: true })
    const originalGeneration = (await readCopyrightCasePurgeFixtureObject(sharedKey))?.generation

    await expect(purgeCopyrightCase(first.noticeId, PURGE_NOW)).resolves.toBe(true)
    expect(await bucket.countVersions(sharedKey)).toBe(4)
    expect((await readCopyrightCasePurgeFixtureObject(sharedKey))?.claimed).toBe(false)
    expect((await readCopyrightCasePurgeFixtureObject(sharedKey))?.generation).not.toBe(
      originalGeneration,
    )
    expect(await readCopyrightCasePurgeFixture(second.noticeId)).toMatchObject({
      live: true,
      artifactCount: 2,
    })

    // One private object and two pages of the shared object are three activations.
    await expect(purgeCopyrightCase(second.noticeId, PURGE_NOW)).resolves.toBe('more')
    await expect(purgeCopyrightCase(second.noticeId, PURGE_NOW)).resolves.toBe('more')
    await expect(purgeCopyrightCase(second.noticeId, PURGE_NOW)).resolves.toBe(false)
    await assertSharedObjectDeleted(sharedKey, await bucket.countVersions(sharedKey))
    await assertKeyReused(sharedKey)
  }, 30_000)
})
