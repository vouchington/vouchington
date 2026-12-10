import { describe, expect, it, onTestFinished } from 'vitest'
import { insertTestLateCopyrightLift } from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import { afterBoundedPostgresQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { useAutomaticProvisionalWithholding } from '@voucha/test-helpers/services/copyright-notices/automatic-withholding'
import { createRetentionEmailCase } from '@voucha/test-helpers/services/copyright-notices/retention-email-case'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import {
  publishCopyrightCasePurgeCoverage,
  readCopyrightCasePurgeFixture,
  settleCopyrightCasePurgeFixtureActions,
} from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import { purgeCopyrightCase } from '@services/copyright-notices/retention-case-purge-page'

describe('copyright case purge and late children', () => {
  useAutomaticProvisionalWithholding()
  const bucket = useCopyrightEvidenceBucket()

  it('rolls back the case when a new child commits after its deletion step', async () => {
    const entry = await createRetentionEmailCase()
    await settleCopyrightCasePurgeFixtureActions(entry.noticeId)
    await publishCopyrightCasePurgeCoverage(entry.noticeId)
    for (const key of entry.evidenceKeys) await bucket.put(key)
    const before = await readCopyrightCasePurgeFixture(entry.noticeId)
    const aggregate = await getCopyrightNoticePrivateAggregate(entry.noticeId)
    const restrictionId = aggregate?.restrictions[0]?.id
    if (!restrictionId) throw new Error('Missing copyright restriction')
    const hook = afterBoundedPostgresQueryForTest(
      '/* scopeCopyrightCasePurgeChildPage */',
      values => values.includes(entry.noticeId) && values.includes('copyright_restrictions'),
      () => insertTestLateCopyrightLift(restrictionId, entry.moderator.id),
    )
    onTestFinished(hook)
    const now = new Date('2100-01-01T12:00:00.000Z')
    try {
      await expect(purgeCopyrightCase(entry.noticeId, now)).rejects.toMatchObject({ code: '23503' })
    } finally {
      hook()
    }
    expect(await readCopyrightCasePurgeFixture(entry.noticeId)).toEqual(before)
    await expect(purgeCopyrightCase(entry.noticeId, now)).resolves.toBe(true)
  })
})
