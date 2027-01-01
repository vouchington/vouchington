import { createTestUser } from '@voucha/test-helpers'
import {
  observeTestPostgresClientQueries,
  observeTestPostgresQueryPools,
} from '@voucha/test-helpers/postgres-query-pool-observer'
import { eraseTestCopyrightEmailIntakeOriginal } from '@voucha/test-helpers/copyright-email-intake-retention'
import {
  commitCopyrightEmailReceiptErasureMarker,
  readCopyrightEmailReceiptErasedAt,
  readCopyrightIntakeRetentionState,
} from '@voucha/test-helpers/copyright-email-retention-state'
import { createRetentionParsedEmail } from '@voucha/test-helpers/services/copyright-notices/retention-parsed-email'
import { describe, expect, it } from 'vitest'
import { getCopyrightStaffEmailIntake } from './read-models-staff-email-intake.mts'

describe('staff email intake source availability', () => {
  it.each([
    {
      label: 'its receipt is marked erased',
      changeSource: commitCopyrightEmailReceiptErasureMarker,
      erasedAt: expect.any(Date),
      hasRawObject: true,
      parseCount: 0,
    },
    {
      label: 'its original pointer is cleared',
      changeSource: eraseTestCopyrightEmailIntakeOriginal,
      erasedAt: null,
      hasRawObject: false,
      parseCount: 1,
    },
  ])(
    'hides the detail when $label',
    async ({ changeSource, erasedAt, hasRawObject, parseCount }) => {
      const moderator = await createTestUser({ extraRoles: ['moderator'] })
      const label = 'staff-detail-retention'
      const intake = await createRetentionParsedEmail(label, { reply: true })

      await expect(getCopyrightStaffEmailIntake(intake.id, moderator)).resolves.toMatchObject({
        id: intake.id,
        parsed_email: { subject: `Subject ${label}`, body_text: `Body of ${label}` },
        raw_email: { download_url: `/api/v1/copyright-email-intakes/${intake.id}/raw` },
      })

      await changeSource(intake.id)

      await expect(readCopyrightEmailReceiptErasedAt(intake.id)).resolves.toEqual(erasedAt)
      await expect(readCopyrightIntakeRetentionState(intake.id)).resolves.toMatchObject({
        intakeExists: true,
        hasRawObject,
        parseCount,
      })
      await expect(getCopyrightStaffEmailIntake(intake.id, moderator)).resolves.toBeNull()
    },
  )

  it('reads an unlinked intake from the primary in one statement without opening a transaction', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const intake = await createRetentionParsedEmail('staff-detail-single-read', { reply: false })
    const { pools } = await observeTestPostgresQueryPools(
      '/* getCopyrightStaffEmailIntake */',
      () => getCopyrightStaffEmailIntake(intake.id, moderator),
    )
    expect(pools).toEqual(['write'])
    const clientObserved = await observeTestPostgresClientQueries(() =>
      getCopyrightStaffEmailIntake(intake.id, moderator),
    )
    expect(clientObserved.queries).toEqual([])
  })
})
