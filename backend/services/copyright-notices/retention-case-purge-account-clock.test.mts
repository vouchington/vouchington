import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createRetentionMinimalCase } from '@voucha/test-helpers/services/copyright-notices/retention-minimal-case'
import {
  addCopyrightCasePurgeFixtureParty,
  readCopyrightCasePurgeFixture,
  readCopyrightCasePurgeFixtureAccountClock,
} from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import {
  placeUserPreservationHold,
  releaseUserPreservationHold,
} from '@services/users/preservation-holds'
import { purgeCopyrightCase } from './retention-case-purge-page.mts'

describe('copyright case purge and account holds', () => {
  it('preserves a held party and advances its legal clock from the durable release', async () => {
    const [administrator, party, entry] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
      createRetentionMinimalCase(),
    ])
    await addCopyrightCasePurgeFixtureParty(entry.noticeId, party.id)
    await placeUserPreservationHold(administrator, party.id, 'Copyright preservation')
    const future = new Date('2100-01-01T12:00:00.000Z')
    await expect(purgeCopyrightCase(entry.noticeId, future)).resolves.toBe(false)
    expect(await readCopyrightCasePurgeFixture(entry.noticeId)).toMatchObject({ live: true })
    const release = await releaseUserPreservationHold(administrator, party.id)
    await expect(purgeCopyrightCase(entry.noticeId, release.released_at!)).resolves.toBe(false)
    const after = await readCopyrightCasePurgeFixtureAccountClock(party.id)
    expect(after.noticeClock).toEqual(release.released_at)
  })
})
