import { describe, expect, it } from 'vitest'
import { useCopyrightOperationalCursorReservation } from '@voucha/test-helpers/copyright-operational-cursor-reservation'
import { readCopyrightIntakeRetentionState } from '@voucha/test-helpers/copyright-email-retention-state'
import { createRetentionParsedEmail } from '@voucha/test-helpers/services/copyright-notices/retention-parsed-email'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import { runCopyrightOperationalRetentionCleanup } from './cleanup-copyright-operational.mts'

const DAY_MS = 24 * 60 * 60 * 1_000
const future = (days: number) => new Date(Date.now() + days * DAY_MS)

describe('runCopyrightOperationalRetentionCleanup', () => {
  useCopyrightOperationalCursorReservation()
  const bucket = useCopyrightEvidenceBucket()

  it('scopes unlinked email intake erasure to explicit intake ids when provided', async () => {
    const intake = await createRetentionParsedEmail('scoped-unlinked-intake')
    await bucket.put(intake.raw_storage_key)

    await expect(
      runCopyrightOperationalRetentionCleanup({
        activeFamilies: ['copyrightUnlinkedEmailIntakes'],
        limits: { batchSize: 20, maxBatches: 1 },
        unlinkedEmailIntakeIds: [],
        now: future(91),
      }),
    ).resolves.toEqual({
      copyrightUnlinkedEmailIntakes: { scanned: 0, erased: 0, hasMore: false },
    })
    await expect(readCopyrightIntakeRetentionState(intake.id)).resolves.toMatchObject({
      intakeExists: true,
      hasRawObject: true,
    })

    await expect(
      runCopyrightOperationalRetentionCleanup({
        activeFamilies: ['copyrightUnlinkedEmailIntakes'],
        limits: { batchSize: 20, maxBatches: 1 },
        unlinkedEmailIntakeIds: [intake.id],
        now: future(91),
      }),
    ).resolves.toEqual({
      copyrightUnlinkedEmailIntakes: { scanned: 1, erased: 1, hasMore: false },
    })
    await expect(readCopyrightIntakeRetentionState(intake.id)).resolves.toMatchObject({
      intakeExists: true,
      hasRawObject: false,
    })
    expect(await bucket.countVersions(intake.raw_storage_key)).toBe(0)
  })
})
