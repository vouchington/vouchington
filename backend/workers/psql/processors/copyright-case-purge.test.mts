import { describe, expect, it, onTestFinished } from 'vitest'
import { afterBoundedPostgresQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { useAutomaticProvisionalWithholding } from '@voucha/test-helpers/services/copyright-notices/automatic-withholding'
import { createRetentionEmailCase } from '@voucha/test-helpers/services/copyright-notices/retention-email-case'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import {
  insertTestLateCopyrightLift,
  publishCopyrightCasePurgeCoverage,
  readCopyrightCasePurgeFixture,
  readCopyrightCasePurgeFixtureObject,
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
      await expect(purgeCopyrightCase(entry.noticeId, now)).rejects.toMatchObject({
        constraint: 'fk_copyright_restriction_administrator_lifts__restriction',
      })
    } finally {
      hook()
    }
    expect(await readCopyrightCasePurgeFixture(entry.noticeId)).toEqual(before)
    const remaining = await Promise.all(entry.evidenceKeys.map(key => bucket.countVersions(key)))
    expect(remaining.every(count => count > 0)).toBe(true)
    await expect(purgeCopyrightCase(entry.noticeId, now)).resolves.toBe(true)
    const removed = await Promise.all(entry.evidenceKeys.map(key => bucket.countVersions(key)))
    expect(removed.every(count => count === 0)).toBe(true)
  })

  it('retries committed storage claims after a version deletion fails', async () => {
    const entry = await createRetentionEmailCase()
    await settleCopyrightCasePurgeFixtureActions(entry.noticeId)
    await publishCopyrightCasePurgeCoverage(entry.noticeId)
    const key = entry.evidenceKeys[0]!
    await bucket.put(key, { versions: 2 })
    await bucket.refuse(key)

    const now = new Date('2100-01-01T12:00:00.000Z')
    await expect(purgeCopyrightCase(entry.noticeId, now)).rejects.toThrow(
      /Copyright evidence delete refused/,
    )
    expect(await readCopyrightCasePurgeFixture(entry.noticeId)).toMatchObject({ live: false })
    expect(await readCopyrightCasePurgeFixtureObject(key)).toMatchObject({ claimed: true })
    expect(await bucket.countVersions(key)).toBe(2)

    await bucket.allow(key)
    await purgeCopyrightCase(entry.noticeId, now)
    expect(await bucket.countVersions(key)).toBe(0)
    await expect(readCopyrightCasePurgeFixtureObject(key)).resolves.toBeNull()
  })
})
