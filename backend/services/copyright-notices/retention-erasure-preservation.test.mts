import { describe, expect, it } from 'vitest'
import { beginTransaction, createTestUserDirect } from '@voucha/test-helpers'
import {
  prepareCopyrightRationalePreservationPage,
  readCopyrightRationalePreservationPage,
} from '@voucha/test-helpers/copyright-rationale-preservation'
import { testRationaleRetentionEligible } from '@voucha/test-helpers/security-retention'
import { cleanupSecuritySourcePageInTransaction } from '../data-retention/security-record-page.mts'
import { sourcePlan } from '../data-retention/security-record-plans.mts'

describe('copyright rationale retention preservation', () => {
  it('keeps the case rationale while retiring an eligible account attempt from the same page', async () => {
    const actor = await createTestUserDirect()
    await using query = await beginTransaction()
    const [caseRationaleId, eligibleId, nextPageId] =
      await prepareCopyrightRationalePreservationPage(query, actor.id)
    const ids = [caseRationaleId, eligibleId, nextPageId]
    const before = await readCopyrightRationalePreservationPage(query, ids)
    const now = new Date('2026-11-16T12:00:00.000Z')
    const cutoff = sourcePlan('copyright_rationales_attempts', now).cutoffAt
    expect(await testRationaleRetentionEligible(query, caseRationaleId, cutoff)).toBe(false)
    expect(await testRationaleRetentionEligible(query, nextPageId, cutoff)).toBe(true)
    expect(
      await cleanupSecuritySourcePageInTransaction(query, 'copyright_rationales_attempts', 2, now),
    ).toEqual({ deleted: 1, hasMore: true })
    expect(await readCopyrightRationalePreservationPage(query, ids)).toEqual(
      before.filter(row => row.id !== eligibleId),
    )
  })
})
