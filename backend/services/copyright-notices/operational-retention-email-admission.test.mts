import { describe, expect, it } from 'vitest'
import { useCopyrightOperationalCursorReservation } from '@voucha/test-helpers/copyright-operational-cursor-reservation'
import { readCopyrightIntakeRecommendationCount } from '@voucha/test-helpers/copyright-operational-email-retention'
import { deleteCopyrightRecommendationPageForTest } from '@voucha/test-helpers/copyright-recommendation-page'
import {
  commitCopyrightEmailReceiptErasureMarker,
  readCopyrightIntakeRetentionState,
} from '@voucha/test-helpers/copyright-email-retention-state'
import { createRetentionParsedEmail } from '@voucha/test-helpers/services/copyright-notices/retention-parsed-email'
import { readTestPendingCopyrightAgentDispatches } from '@voucha/test-helpers/services/copyright-notices/pending-agent-dispatches'
import { appendCopyrightEmailIntakeRecommendation } from './email-recommendations.mts'
import { getCopyrightEmailIntakeForAgent } from './email-intake-parses.mts'

describe('copyright email admission during operational erasure', () => {
  useCopyrightOperationalCursorReservation()
  it('caps recommendation deletion to the remaining child budget', async () => {
    const intake = await createRetentionParsedEmail('recommendation-page-budget')
    for (const marker of [1, 2]) {
      await appendCopyrightEmailIntakeRecommendation({
        intakeId: intake.id,
        inputSha256: Buffer.alloc(32, marker),
        promptVersion: 'budget-test',
        model: 'test-model',
        structuredOutput: { marker },
      })
    }
    expect(await readCopyrightIntakeRecommendationCount(intake.id)).toBe(2)
    expect(await deleteCopyrightRecommendationPageForTest(intake.id, 1)).toBe(1)
    expect(await readCopyrightIntakeRecommendationCount(intake.id)).toBe(1)
    expect(await deleteCopyrightRecommendationPageForTest(intake.id, 1)).toBe(1)
    expect(await readCopyrightIntakeRecommendationCount(intake.id)).toBe(0)
    expect(await readCopyrightIntakeRetentionState(intake.id)).toMatchObject({
      intakeExists: true,
      receiptExists: true,
    })
  })

  it('stops dispatch and plaintext loading when the receipt is marked for erasure', async () => {
    const intake = await createRetentionParsedEmail('agent-erasure-admission')
    await expect(readTestPendingCopyrightAgentDispatches(intake.id)).resolves.toEqual([
      { kind: 'email', intakeId: intake.id },
    ])
    await commitCopyrightEmailReceiptErasureMarker(intake.id)
    expect(await readCopyrightIntakeRetentionState(intake.id)).toMatchObject({
      intakeExists: true,
      parseCount: 0,
      attachmentCount: 0,
    })
    await expect(readTestPendingCopyrightAgentDispatches(intake.id)).resolves.toEqual([])
    await expect(getCopyrightEmailIntakeForAgent(intake.id)).resolves.toBeNull()
  })
})
