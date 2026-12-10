import { createTestUser } from '@voucha/test-helpers'
import { COPYRIGHT_EMAIL_THREAD_CHANGED } from '@modules/on-error/error-codes'
import {
  createUnparsedCopyrightEmailIntake,
  readCopyrightEmailPromotionEffects,
} from '@voucha/test-helpers/copyright-email-intake-fixtures'
import { readCopyrightEmailIntakeNoticeLinks } from '@voucha/test-helpers/data-stores/psql/copyright-email-intakes'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { copyrightEmailPromotionInput } from '@voucha/test-helpers/services/copyright-notices/email-thread-cases'
import { describe, expect, it, onTestFinished } from 'vitest'
import { promoteCopyrightEmailIntake } from './email-promotion.mts'

describe('copyright email promotion replay and case erasure', () => {
  it('maps a deadlocked admission to a domain conflict without promotion effects', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const intake = await createUnparsedCopyrightEmailIntake()
    const input = await copyrightEmailPromotionInput(moderator, intake.id)
    const failure = Object.assign(new Error('deadlock detected'), { code: '40P01' })
    let reachedRead = false
    const restore = runBeforePostgresStatementForTest(
      '/* promoteCopyrightEmailIntake:read */',
      async () => {
        reachedRead = true
        throw failure
      },
    )
    onTestFinished(restore)
    try {
      await expect(promoteCopyrightEmailIntake(input)).rejects.toMatchObject({
        status: 409,
        code: COPYRIGHT_EMAIL_THREAD_CHANGED,
        cause: failure,
      })
    } finally {
      restore()
    }
    expect(reachedRead).toBe(true)
    expect(await readCopyrightEmailIntakeNoticeLinks(intake.id)).toEqual([])
    expect(
      await readCopyrightEmailPromotionEffects(intake.id, input.targets[0]!.placementId),
    ).toMatchObject({ reviews: 0, evidence: 0, notice_targets: 0 })
  })
})
