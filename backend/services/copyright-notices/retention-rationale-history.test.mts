import { describe, expect, it } from 'vitest'
import { withCopyrightRationaleRetentionScene } from '@voucha/test-helpers/copyright-rationale-retention-scene'

describe('copyright attempted rationale retention', () => {
  it.each(['eu_dsa', 'uk'] as const)(
    'keeps an old %s attempt for the lifetime of the case',
    async jurisdiction => {
      await withCopyrightRationaleRetentionScene(async scene => {
        const { noticeId, claimantId, rationaleId, intakeRationaleId } =
          await scene.createCase(jurisdiction)
        const current = await scene.caseResult(noticeId)
        expect(current).toEqual({ outcome: 'no_action', rationale: 'final reason' })
        expect(await scene.eligible(rationaleId)).toBe(false)

        const holdId = await scene.hold(claimantId)
        expect(await scene.eligible(rationaleId)).toBe(false)
        expect(await scene.deleteEligible(rationaleId)).toBe(0)
        await scene.release(holdId)

        expect(await scene.eligible(rationaleId)).toBe(false)
        expect(await scene.deleteEligible(rationaleId)).toBe(0)
        expect(await scene.eligible(intakeRationaleId)).toBe(false)
        expect(await scene.deleteEligible(intakeRationaleId)).toBe(0)
        expect(await scene.caseResult(noticeId)).toEqual(current)
      })
    },
  )

  it('resolves an audit rationale through the published review row', async () => {
    await withCopyrightRationaleRetentionScene(async scene => {
      const { rationaleId, reviewIdentityId, reviewEventId } = await scene.createReview()
      expect(reviewEventId).toBe(reviewIdentityId)
      expect(await scene.eligible(rationaleId)).toBe(true)
      expect(await scene.deleteEligible(rationaleId)).toBe(1)
    })
  })

  it('retires an old account attempt while the effective termination explanation remains', async () => {
    await withCopyrightRationaleRetentionScene(async scene => {
      const { accountId, rationaleId } = await scene.createAccountTermination()
      const current = await scene.accountResult(accountId)
      expect(current).toEqual({
        outcome: 'terminate',
        currentRationale: 'current termination explanation',
        effectiveRationale: 'effective termination explanation',
      })
      expect(await scene.eligible(rationaleId)).toBe(true)
      expect(await scene.deleteEligible(rationaleId)).toBe(1)
      expect(await scene.accountResult(accountId)).toEqual(current)
    })
  })
})
