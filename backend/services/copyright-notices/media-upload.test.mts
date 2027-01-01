import { appendTestCopyrightNoticeSubmission } from '@voucha/test-helpers/copyright-notice-submissions'
import { appendCopyrightLegalHoldAssessment, resolveCopyrightLegalHold } from './index.mts'
import { describe, expect, it } from 'vitest'
import { write } from '@data-stores/psql'
import { createTestUserDirect } from '@voucha/test-helpers'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import {
  createCopyrightRestorationHoldFixture,
  createCounterNoticeRestoreIntent,
} from '@voucha/test-helpers/copyright-restoration-hold-fixtures'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import { canDeliverMediaObject } from '@services/images/media-delivery'
import { acceptCopyrightNoticeAndImposeRestriction } from './restrictions.mts'
import { processCopyrightActionIntent } from './action-delivery-process.mts'
import { randomBytes } from 'node:crypto'

async function completedUpload(owner: string, type: string, digest: Buffer) {
  const { rows } = await write<{ id: string }>(
    `/* createPrivateTestUpload */
    INSERT INTO media_uploads(user_id,content_type,content_length,status)
    VALUES ($1,$2,100,'processing') RETURNING id`,
    [owner, type],
  )
  const id = rows[0]!.id
  await write(
    `/* finishPrivateTestUpload */ UPDATE media_uploads SET status='complete', sha256=$2 WHERE id=$1`,
    [id, digest],
  )
  return id
}

describe('private upload copyright', () => {
  useFeatureFlags('privateMediaUploads')
  it.each(['video/mp4', 'audio/wav'])('withholds and restores %s', async type => {
    const owner = await createTestUserDirect()
    const digest = randomBytes(32)
    const id = await completedUpload(owner.id, type, digest)
    const { notice, aggregate, assessment, moderator } =
      await createCopyrightRestorationHoldFixture(1, undefined, id)
    const targetId = aggregate.targets[0]!.id
    const restriction = await acceptCopyrightNoticeAndImposeRestriction({
      noticeId: notice.id,
      targetId,
      assessmentId: assessment.id,
      imposedAt: new Date('2026-07-01T12:00:00.000Z'),
      imposedById: moderator.id,
    })
    const current = await getCopyrightNoticePrivateAggregate(notice.id)
    const intent = current!.actionIntents.find(row => row.action === 'withhold')!
    expect(await processCopyrightActionIntent(intent.id)).toBe('applied')
    const key = `derived/${id}/mobile.mp4`
    expect(await canDeliverMediaObject(id, key)).toBe(false)
    const copy = await completedUpload(owner.id, type, digest)
    const matches = () =>
      write(
        `/* testUploadMatches */ SELECT id FROM copyright_staydown_matches WHERE media_upload_id=$1 AND match_kind='exact'`,
        [copy],
      )
    expect((await matches()).rowCount).toBe(1)
    const { now, restore } = await createCounterNoticeRestoreIntent({
      claimant: owner,
      moderator,
      noticeId: notice.id,
      targetId,
      restrictionId: restriction.id,
      placementRevision: 0,
    })
    expect(await processCopyrightActionIntent(restore.id, now)).toBe('applied')
    expect(await canDeliverMediaObject(id, key)).toBe(true)
    expect((await matches()).rowCount).toBe(0)
    const holdSubmission = await appendTestCopyrightNoticeSubmission({
      noticeId: notice.id,
      kind: 'court_or_ccb_hold',
      receivedAt: new Date('2026-07-03T12:00:00.000Z'),
      sourceKind: 'email',
      submittedByUserId: null,
      bodyCiphertext: 'court filing',
    })
    const hold = await appendCopyrightLegalHoldAssessment({
      currentUser: moderator,
      submissionId: holdSubmission.id,
      assessedAt: new Date(now.getTime() + 60000),
      fromOriginalClaimant: true,
      proceedingKind: 'federal_court',
      ccbClaimKind: null,
      commencedAt: new Date('2026-07-03T11:00:00.000Z'),
      receivedByDesignatedAgentAt: new Date('2026-07-03T12:00:00.000Z'),
      sameMaterial: true,
      targetIds: [targetId],
      rationale: 'Verified federal court filing.',
    })
    expect(await canDeliverMediaObject(id, key)).toBe(false)
    const held = await getCopyrightNoticePrivateAggregate(notice.id)
    const denial = held!.actionIntents.find(
      row => row.action === 'withhold' && row.id !== intent.id,
    )!
    expect(await processCopyrightActionIntent(denial.id, new Date(now.getTime() + 120000))).toBe(
      'applied',
    )
    await resolveCopyrightLegalHold({
      currentUser: moderator,
      assessmentId: hold.id,
      resolvedAt: new Date(now.getTime() + 180000),
      resolutionKind: 'dismissed',
      rationale: 'Court dismissed the case.',
    })
    const released = await getCopyrightNoticePrivateAggregate(notice.id)
    const release = released!.actionIntents.find(
      row => row.action === 'restore' && row.id !== restore.id,
    )!
    expect(await processCopyrightActionIntent(release.id, new Date(now.getTime() + 240000))).toBe(
      'applied',
    )
    expect(await canDeliverMediaObject(id, key)).toBe(true)
  })
})
