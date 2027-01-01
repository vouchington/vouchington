import { rewritePostgresTransactionRowsForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { recoverBlockedCopyrightHoldRestoration } from './hold-restoration-recovery.mts'
import { verifyCopyrightCaseChildPage } from './retention-case-purge-children.mts'
import { COPYRIGHT_CASE_PURGE_PHASES } from './retention-case-purge-order.mts'
import { purgeCopyrightCase } from './retention-case-purge-page.mts'
import { beginTransaction } from '@data-stores/psql'
import { useCopyrightCasePurgePageSize } from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import { deleteMediaUpload } from '@services/images/media-uploads'
import { readCopyrightStaydownEntries } from '@voucha/test-helpers/data-stores/psql/copyright-staydown'
import {
  backfillCopyrightStaydownExactMatchesPage,
  searchPendingStaydownBackfillEntryIds,
} from './staydown-backfill.mts'
import { appendTestCopyrightNoticeSubmission } from '@voucha/test-helpers/copyright-notice-submissions'
import { appendCopyrightLegalHoldAssessment, resolveCopyrightLegalHold } from './index.mts'
import { describe, expect, it } from 'vitest'
import {
  completedUpload,
  countUploadMatches,
  observeUploadCaseLock,
} from '@voucha/test-helpers/entities/copyright-uploads'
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

describe('private upload copyright', () => {
  useFeatureFlags('privateMediaUploads')
  const setPageSize = useCopyrightCasePurgePageSize()
  it('excludes a concurrent case writer before locking the upload', async () => {
    const owner = await createTestUserDirect()
    const id = await completedUpload(owner.id, 'audio/wav', randomBytes(32))
    const { notice, intent } = await restrictUpload(id)
    const { locks, stop } = observeUploadCaseLock(id, notice.id)
    try {
      expect(await processCopyrightActionIntent(intent.id)).toBe('applied')
      expect(locks).toEqual([true])
    } finally {
      stop()
    }
  })
  it('records both notices at the same upload revision', async () => {
    const owner = await createTestUserDirect()
    const id = await completedUpload(owner.id, 'audio/wav', randomBytes(32))
    const first = await restrictUpload(id)
    const second = await restrictUpload(id)
    for (const row of [first, second]) {
      expect(await processCopyrightActionIntent(row.intent.id)).toBe('applied')
      const current = await getCopyrightNoticePrivateAggregate(row.notice.id)
      expect(current?.lifecycleEvents.map(event => event.change_type)).toContain(
        'placement_withheld',
      )
    }
  })
  it('blocks a one-row purge page with an active upload match', async () => {
    await setPageSize(1)
    const owner = await createTestUserDirect()
    const digest = randomBytes(32)
    const id = await completedUpload(owner.id, 'audio/wav', digest)
    const { notice, intent } = await restrictUpload(id)
    await processCopyrightActionIntent(intent.id)
    const copy = await completedUpload(owner.id, 'audio/wav', digest)
    expect(await countUploadMatches(copy)).toBe(1)
    expect(await purgeCopyrightCase(notice.id, new Date('2100-01-01'))).toBe(false)
    // Other blockers can short-circuit verification before the match phase.
    await using query = await beginTransaction()
    const phase = COPYRIGHT_CASE_PURGE_PHASES.findIndex(
      ([table]) => table === 'copyright_staydown_matches',
    )
    const page = await verifyCopyrightCaseChildPage(query, notice.id, phase, undefined, 1)
    expect(page.processed).toBe(1)
    const next = await verifyCopyrightCaseChildPage(query, notice.id, phase, page.childFrames, 1)
    expect(next.processed).toBe(0)
  })
  it.each([false, true])(
    'creates a late upload hold intent when already withheld is %s',
    async overlap => {
      const owner = await createTestUserDirect()
      const id = await completedUpload(owner.id, 'audio/wav', randomBytes(32))
      const row = await restrictUpload(id)
      const other = overlap ? await restrictUpload(id) : undefined
      expect(await processCopyrightActionIntent(row.intent.id)).toBe('applied')
      const { now, restore } = await createCounterNoticeRestoreIntent({
        claimant: owner,
        moderator: row.moderator,
        noticeId: row.notice.id,
        targetId: row.targetId,
        restrictionId: row.restriction.id,
        placementRevision: 0,
      })
      expect(await processCopyrightActionIntent(restore.id, now)).toBe('applied')
      expect(await canDeliverMediaObject(id, `uploads/${id}`)).toBe(!other)
      await imposeHold(row, now)
      const current = await getCopyrightNoticePrivateAggregate(row.notice.id)
      const late = current?.actionIntents.find(
        intent => intent.action === 'withhold' && intent.id !== row.intent.id,
      )
      expect(late).toBeDefined()
      expect(await processCopyrightActionIntent(late!.id, new Date(now.getTime() + 120000))).toBe(
        'applied',
      )
      expect(await canDeliverMediaObject(id, `uploads/${id}`)).toBe(false)
    },
  )
  it.each(['video/mp4', 'audio/wav'])('withholds and restores %s', async type => {
    const owner = await createTestUserDirect()
    const digest = randomBytes(32)
    const id = await completedUpload(owner.id, type, digest)
    const previousOwner = await createTestUserDirect()
    const [first, second, unrelated] = await Promise.all([
      completedUpload(previousOwner.id, type, digest),
      completedUpload(owner.id, type, digest),
      completedUpload(owner.id, type, randomBytes(32)),
    ])
    const { notice, targetId, restriction, intent, moderator } = await restrictUpload(id)
    expect(await processCopyrightActionIntent(intent.id)).toBe('applied')
    const key = `derived/${id}/mobile.mp4`
    expect(await canDeliverMediaObject(id, key)).toBe(false)
    const copy = await completedUpload(owner.id, type, digest)
    expect(await countUploadMatches(copy)).toBe(1)
    const [entry] = await readCopyrightStaydownEntries(notice.id)
    if (!entry) throw new Error('Missing confirmed upload entry')
    expect((await searchPendingStaydownBackfillEntryIds({ ids: [entry.id] })).results).toEqual([
      entry.id,
    ])
    const page = () => backfillCopyrightStaydownExactMatchesPage(entry.id, 1)
    expect(await page()).toEqual({ inserted: 1, hasMore: true })
    expect(await page()).toEqual({ inserted: 1, hasMore: true })
    // The later upload already raised its alert at completion.
    expect(await page()).toEqual({ inserted: 0, hasMore: false })
    expect(await page()).toEqual({ inserted: 0, hasMore: false })
    expect((await searchPendingStaydownBackfillEntryIds({ ids: [entry.id] })).results).toEqual([])
    expect(await Promise.all([first, second, copy, id, unrelated].map(countUploadMatches))).toEqual(
      [1, 1, 1, 0, 0],
    )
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
    expect(await Promise.all([first, second, copy].map(countUploadMatches))).toEqual([0, 0, 0])
    const dismiss = await imposeHold({ notice, targetId, moderator }, now)
    expect(await canDeliverMediaObject(id, key)).toBe(false)
    const held = await getCopyrightNoticePrivateAggregate(notice.id)
    const denial = held!.actionIntents.find(
      row => row.action === 'withhold' && row.id !== intent.id,
    )!
    expect(await processCopyrightActionIntent(denial.id, new Date(now.getTime() + 120000))).toBe(
      'applied',
    )
    await dismiss()
    const released = await getCopyrightNoticePrivateAggregate(notice.id)
    const release = released!.actionIntents.find(
      row => row.action === 'restore' && row.id !== restore.id,
    )!
    expect(await processCopyrightActionIntent(release.id, new Date(now.getTime() + 240000))).toBe(
      'applied',
    )
    expect(await canDeliverMediaObject(id, key)).toBe(true)
  })

  it('treats withholding a deleted upload as stale', async () => {
    const owner = await createTestUserDirect()
    const id = await completedUpload(owner.id, 'video/mp4', randomBytes(32))
    const { intent } = await restrictUpload(id)
    await deleteMediaUpload(owner.id, id)
    expect(await processCopyrightActionIntent(intent.id)).toBe('stale')
    expect(await canDeliverMediaObject(id, `uploads/${id}`)).toBe(false)
  })
  it('finishes restoration without republishing a deleted upload', async () => {
    const owner = await createTestUserDirect()
    const id = await completedUpload(owner.id, 'audio/wav', randomBytes(32))
    const { notice, targetId, restriction, intent, moderator } = await restrictUpload(id)
    expect(await processCopyrightActionIntent(intent.id)).toBe('applied')
    const { now, restore } = await createCounterNoticeRestoreIntent({
      claimant: owner,
      moderator,
      noticeId: notice.id,
      targetId,
      restrictionId: restriction.id,
      placementRevision: 0,
    })

    await deleteMediaUpload(owner.id, id)
    expect(await processCopyrightActionIntent(restore.id, now)).toBe('applied')
    expect(await canDeliverMediaObject(id, `uploads/${id}`)).toBe(false)
  })
  it.each([false, true])('replays a blocked private restore (sweep=%s)', async sweep => {
    const owner = await createTestUserDirect()
    const id = await completedUpload(owner.id, 'audio/wav', randomBytes(32))
    const { notice, targetId, restriction, intent, moderator } = await restrictUpload(id)
    expect(await processCopyrightActionIntent(intent.id)).toBe('applied')
    const { now, restore } = await createCounterNoticeRestoreIntent({
      claimant: owner,
      moderator,
      noticeId: notice.id,
      targetId,
      restrictionId: restriction.id,
      placementRevision: 0,
    })

    const dismiss = await imposeHold({ notice, targetId, moderator }, now)
    expect(await processCopyrightActionIntent(restore.id, new Date(now.getTime() + 120000))).toBe(
      'not_claimed',
    )
    expect(await canDeliverMediaObject(id, `uploads/${id}`)).toBe(false)
    // Simulate an intent beyond the bounded immediate replay page.
    const stop = rewritePostgresTransactionRowsForTest(
      '/* selectBlockedCopyrightRestoreIntentIds */',
      values => sweep && values.includes(notice.id),
      () => [],
    )
    try {
      await dismiss()
    } finally {
      stop()
    }
    expect(
      await recoverBlockedCopyrightHoldRestoration(restore.id, new Date(now.getTime() + 210000)),
    ).toBe(sweep ? 1 : 0)
    expect(await processCopyrightActionIntent(restore.id, new Date(now.getTime() + 240000))).toBe(
      'applied',
    )
    expect(await canDeliverMediaObject(id, `uploads/${id}`)).toBe(true)
  })
})
async function restrictUpload(id: string) {
  const { notice, aggregate, assessment, moderator } = await createCopyrightRestorationHoldFixture(
    1,
    undefined,
    id,
  )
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
  return { notice, targetId, restriction, intent, moderator }
}

async function imposeHold(
  {
    notice,
    targetId,
    moderator,
  }: Pick<Awaited<ReturnType<typeof restrictUpload>>, 'notice' | 'targetId' | 'moderator'>,
  now: Date,
) {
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
  return () =>
    resolveCopyrightLegalHold({
      currentUser: moderator,
      assessmentId: hold.id,
      resolvedAt: new Date(now.getTime() + 180000),
      resolutionKind: 'dismissed',
      rationale: 'Court dismissed the case.',
    })
}
