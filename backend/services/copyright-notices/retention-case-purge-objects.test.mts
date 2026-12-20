import { describe, expect, it } from 'vitest'
import { beginTransaction } from '@voucha/test-helpers'
import { createUnparsedCopyrightEmailIntake } from '@voucha/test-helpers/copyright-email-intake-fixtures'
import { linkCopyrightEmailIntakeToNotice } from '@voucha/test-helpers/copyright-email-intake-link'
import { deleteCopyrightCaseEmailThreadLinkPage } from './retention-case-purge-email-links.mts'
import { waitForBlockedTestWriters } from '@voucha/test-helpers/postgres-lock-wait'
import {
  addRetentionArtifact,
  createRetentionMinimalCase,
} from '@voucha/test-helpers/services/copyright-notices/retention-minimal-case'
import {
  attachExistingEvidence,
  boundClaimRace,
  overlapClaimBatches,
  readEvidenceClaims,
} from '@voucha/test-helpers/services/copyright-notices/retention-object-claims'
import { useCopyrightIntakeEnvironment } from '@voucha/test-helpers/services/copyright-notices/intake-environment'
import { lockCopyrightNoticeForLegalWrite } from './last-legal-activity.mts'
import { deleteCopyrightCaseChildPage } from './retention-case-purge-children.mts'
import { COPYRIGHT_CASE_PURGE_PHASES } from './retention-case-purge-order.mts'
import { claimCopyrightCaseObjects } from './retention-case-purge-objects.mts'

const phase = COPYRIGHT_CASE_PURGE_PHASES.findIndex(
  ([name]) => name === 'copyright_notice_evidence_artifacts',
)
type Session = Awaited<ReturnType<typeof beginTransaction>>

async function firstPage(query: Session, noticeId: string) {
  await boundClaimRace(query)
  await lockCopyrightNoticeForLegalWrite(query, noticeId)
  const detached = new Set<string>()
  const page = await deleteCopyrightCaseChildPage(query, noticeId, phase, undefined, 1, detached)
  return { ...page, detached }
}

async function finish(query: Session, noticeId: string, detached: Set<string>) {
  await claimCopyrightCaseObjects(query, noticeId, detached, 1)
  await query.commit()
}

const claimed = (owner: string) => ({ claimed: true, owner, refs: 0 })

describe('copyright purge object ownership', () => {
  useCopyrightIntakeEnvironment()

  it('finishes opposite one-row pages and gives the last purge both objects', async () => {
    const a = await createRetentionMinimalCase()
    const b = await createRetentionMinimalCase()
    const x = await addRetentionArtifact(a.submissionId)
    const y = await addRetentionArtifact(a.submissionId)
    await addRetentionArtifact(b.submissionId, y)
    await addRetentionArtifact(b.submissionId, x)
    await using left = await beginTransaction()
    await using right = await beginTransaction()
    const first = await firstPage(left, a.noticeId)
    const second = await firstPage(right, b.noticeId)
    await Promise.all([
      deleteCopyrightCaseChildPage(left, a.noticeId, phase, first.childFrames, 1, first.detached),
      deleteCopyrightCaseChildPage(
        right,
        b.noticeId,
        phase,
        second.childFrames,
        1,
        second.detached,
      ),
    ])
    const barrier = await overlapClaimBatches(left, right)
    await Promise.all([
      finish(barrier.left, a.noticeId, first.detached),
      barrier.startRight().then(query => finish(query, b.noticeId, second.detached)),
    ])
    expect(await readEvidenceClaims([x, y])).toEqual([claimed(b.noticeId), claimed(b.noticeId)])
  })

  it.each([true, false])(
    'claims once across the last intake and artifact unlinks, intake first=%s',
    async intakeFirst => {
      const a = await createRetentionMinimalCase()
      const b = await createRetentionMinimalCase()
      const intake = await createUnparsedCopyrightEmailIntake()
      await linkCopyrightEmailIntakeToNotice({
        intakeId: intake.id,
        noticeId: a.noticeId,
        linkKind: 'thread',
      })
      const key = await addRetentionArtifact(b.submissionId, intake.raw_storage_key)
      await using email = await beginTransaction()
      await using artifact = await beginTransaction()
      await boundClaimRace(email)
      await lockCopyrightNoticeForLegalWrite(email, a.noticeId)
      const emailIds = new Set<string>()
      await deleteCopyrightCaseEmailThreadLinkPage(email, a.noticeId, emailIds)
      const { detached: artifactIds } = await firstPage(artifact, b.noticeId)
      const [first, last] = intakeFirst ? [email, artifact] : [artifact, email]
      const owner = intakeFirst ? b.noticeId : a.noticeId
      await claimCopyrightCaseObjects(
        first,
        intakeFirst ? a.noticeId : b.noticeId,
        intakeFirst ? emailIds : artifactIds,
        1,
      )
      const pending = finish(last, owner, intakeFirst ? artifactIds : emailIds)
      await waitForBlockedTestWriters(first, 'lockCopyrightCaseObjects', 1)
      await first.commit()
      await pending
      expect(await readEvidenceClaims([key])).toEqual([claimed(owner)])
    },
  )

  it('sees a direct attach committed while the claim phase waits', async () => {
    const a = await createRetentionMinimalCase()
    const b = await createRetentionMinimalCase()
    const key = await addRetentionArtifact(a.submissionId)
    await using purge = await beginTransaction()
    await using attach = await beginTransaction()
    const { detached } = await firstPage(purge, a.noticeId)
    await boundClaimRace(attach)
    await attachExistingEvidence(attach, b.submissionId, key)
    const pending = finish(purge, a.noticeId, detached)
    await waitForBlockedTestWriters(attach, 'lockCopyrightCaseObjects', 1)
    await attach.commit()
    await pending
    expect(await readEvidenceClaims([key])).toEqual([{ claimed: false, owner: null, refs: 1 }])
  })

  it('rejects an attach behind a committed claim', async () => {
    const { key, owner, result } = await attachBehindClaim(true)
    expect(result).toMatchObject({ status: 'rejected', reason: { code: '23514' } })
    expect(await readEvidenceClaims([key])).toEqual([claimed(owner)])
  })

  it('restores the original and admits the waiting attach on rollback', async () => {
    const { key, result } = await attachBehindClaim(false)
    expect(result.status).toBe('fulfilled')
    expect(await readEvidenceClaims([key])).toEqual([{ claimed: false, owner: null, refs: 2 }])
  })
})

async function attachBehindClaim(commit: boolean) {
  const a = await createRetentionMinimalCase()
  const b = await createRetentionMinimalCase()
  const key = await addRetentionArtifact(a.submissionId)
  await using purge = await beginTransaction()
  await using attach = await beginTransaction()
  const { detached } = await firstPage(purge, a.noticeId)
  await claimCopyrightCaseObjects(purge, a.noticeId, detached, 1)
  await boundClaimRace(attach)
  const pending = Promise.allSettled([attachExistingEvidence(attach, b.submissionId, key)])
  await waitForBlockedTestWriters(purge, 'attachExistingEvidence', 1)
  if (commit) await purge.commit()
  else await purge.rollback()
  const [result] = await pending
  if (result.status === 'fulfilled') await attach.commit()
  else await attach.rollback()
  return { key, owner: a.noticeId, result }
}
