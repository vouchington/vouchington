import {
  addRejectedEvidenceVerification,
  createEvidenceRetentionContext,
  createEvidenceRetentionSourceStates,
  insertRetentionEvidence,
  readRetentionEvidenceIds,
} from '@voucha/test-helpers/entities/memberships/provider-evidence-retention'
import { getTestMembershipProviderObservation } from '@voucha/test-helpers/entities/memberships/provider-observations'
import { describe, expect, it } from 'vitest'
import { runDataRetentionCleanup } from '../cleanup.mts'

const now = new Date('2034-01-01T00:00:00.000Z')
const yearBoundary = new Date('2027-01-01T00:00:00.000Z')
const oldReceipt = new Date('2026-12-31T23:59:59.999Z')
const limits = { batchSize: 10, maxBatches: 1 }

describe('membership provider evidence retention', () => {
  it('deletes rejected evidence only after 30 days and keeps evidence referenced by a verification', async () => {
    const contextId = await createEvidenceRetentionContext()
    const expiredAt = new Date('2033-12-01T00:00:00.000Z')
    const { id: expired } = await insertRetentionEvidence({
      contextId,
      receivedAt: oldReceipt,
      rejectedAt: expiredAt,
    })
    const { id: held } = await insertRetentionEvidence({
      contextId,
      receivedAt: oldReceipt,
      rejectedAt: expiredAt,
    })
    const { id: recent } = await insertRetentionEvidence({
      contextId,
      receivedAt: oldReceipt,
      rejectedAt: new Date('2033-12-03T00:00:00.001Z'),
    })
    await addRejectedEvidenceVerification(contextId, held, expiredAt)
    const recordIds = [expired, recent, held]
    const result = await runDataRetentionCleanup(limits, {
      membershipProviderEvidence: { kind: 'rejected', now, recordIds },
    })
    expect(result).toEqual({ scanned: 2, deleted: 1, next: null, deferred: false })
    expect(await readRetentionEvidenceIds(recordIds)).toEqual([held, recent].toSorted())
  })

  it('keeps the UTC boundary year and its provider event ID and lookup replay keys', async () => {
    const contextId = await createEvidenceRetentionContext()
    const { id, eventId, lookup } = await insertRetentionEvidence({
      contextId,
      receivedAt: yearBoundary,
    })
    const { id: expired } = await insertRetentionEvidence({ contextId, receivedAt: oldReceipt })
    const recordIds = [id, expired]
    const page = await runDataRetentionCleanup(limits, {
      membershipProviderEvidence: { kind: 'verified', now, recordIds },
    })

    expect(page.deleted).toBe(1)
    expect(await readRetentionEvidenceIds(recordIds)).toEqual([id])
    await expect(
      insertRetentionEvidence({ contextId, receivedAt: oldReceipt, eventId }),
    ).rejects.toMatchObject({
      code: '23505',
      constraint: 'idx_membership_provider_evidence_records__context_event',
    })
    await expect(
      insertRetentionEvidence({ contextId, receivedAt: oldReceipt, lookup }),
    ).rejects.toMatchObject({
      code: '23505',
      constraint: 'idx_membership_provider_evidence_records__context_lookup',
    })
  })

  it('keeps both current direct and family observations and retires an unreferenced observation', async () => {
    const { direct, family, expired, expiredObservation } =
      await createEvidenceRetentionSourceStates(oldReceipt)
    const recordIds = [direct, family, expired]

    const first = await runDataRetentionCleanup(
      { ...limits, batchSize: 2 },
      {
        membershipProviderEvidence: { kind: 'verified', now, recordIds },
      },
    )
    expect(first).toMatchObject({ scanned: 2, deleted: 0, deferred: false })
    expect(first.next?.id).toBe(family)
    const second = await runDataRetentionCleanup(limits, {
      membershipProviderEvidence: { kind: 'verified', now, recordIds, after: first.next! },
    })
    expect(second).toEqual({ scanned: 1, deleted: 1, next: null, deferred: false })
    expect(await readRetentionEvidenceIds(recordIds)).toEqual([direct, family].toSorted())
    await expect(getTestMembershipProviderObservation(expiredObservation)).resolves.toBeUndefined()
  })
})
