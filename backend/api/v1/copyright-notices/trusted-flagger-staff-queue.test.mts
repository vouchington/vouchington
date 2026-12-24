import { afterEach, beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  insertOpenCopyrightCounterNoticeDeadline,
  insertReviewedCopyrightFormIntake,
} from '@voucha/test-helpers/data-stores/psql/copyright-staff-queue'
import { withCopyrightStaffQueueHttp } from '@voucha/test-helpers/copyright-staff-queue-http'
import {
  createTestCopyrightTrustedFlagger,
  readTestCopyrightTrustedFlaggerMatch,
  readTestTrustedFlaggerNoticeEffects,
} from '@voucha/test-helpers/copyright-trusted-flaggers'
import { createCopyrightFormFixture } from '@voucha/test-helpers/copyright-route-fixtures'
import { createCopyrightFormIntake } from '@services/copyright-notices'
import { listCopyrightStaffQueuePage } from '@services/copyright-notices/staff-queue-page'
import { copyrightConfig } from '@services/copyright-notices/config'
import { withdrawCopyrightJurisdictionPolicyApproval } from '@services/copyright-notices/jurisdiction-policy'
import {
  approveJurisdictionPolicy,
  seedPendingTerritorialNotice,
} from '@voucha/test-helpers/services/copyright-notices/territorial-routes'
import { useCopyrightIntakeEnvironment } from '@voucha/test-helpers/services/copyright-notices/intake-environment'
import { useCopyrightSwitches } from '@voucha/test-helpers/services/copyright-notices/launch-switches'
import { encodeScopedTierPreciseUuidCursor } from '@modules/pagination'

const priorQueueCursorScope = 'copyright-notices:staff-queue:urgency-asc-waiting-since-asc-id-asc'

const decisionNow = new Date(process.env.VOUCH_PROOF_NOW ?? '2026-10-06T12:00:00.000Z')
if (!Number.isFinite(decisionNow.getTime())) throw new Error('Invalid VOUCH_PROOF_NOW')

describe('trusted-flagger staff queue priority', () => {
  useCopyrightIntakeEnvironment()
  useCopyrightSwitches('trustedFlaggerPriority')

  let restoreConfig: (() => void) | undefined

  beforeAll(async () => {
    await copyrightConfig.waitForInitialization()
    await copyrightConfig.close()
  }, 5_000)

  afterEach(() => {
    restoreConfig?.()
    restoreConfig = undefined
  })

  it('boosts only in-area EU matches within urgency tiers and pages with the new cursor', async () => {
    const administrator = await createTestUser({ administrator: true })
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    let ownedApprovalId: string | undefined
    // Register before approval/setup so every subsequent failure owns normal durable cleanup.
    onTestFinished(async () => {
      if (ownedApprovalId)
        await withdrawCopyrightJurisdictionPolicyApproval(administrator, ownedApprovalId)
    })
    const approval = await approveJurisdictionPolicy(administrator, 'eu_dsa')
    ownedApprovalId = approval.id
    const [unmatchedClaimant, inAreaClaimant, outOfAreaClaimant] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const unmatched = await seedPendingTerritorialNotice('eu_dsa', unmatchedClaimant)
    const interleavingClaimant = await createTestUser()
    const interleavingControl = await seedPendingTerritorialNotice('eu_dsa', interleavingClaimant)
    const inAreaFlagger = await createTestCopyrightTrustedFlagger(administrator, inAreaClaimant.id)
    const boosted = await seedPendingTerritorialNotice('eu_dsa', inAreaClaimant)
    const outOfAreaFlagger = await createTestCopyrightTrustedFlagger(
      administrator,
      outOfAreaClaimant.id,
      'other',
    )
    const outOfArea = await seedPendingTerritorialNotice('eu_dsa', outOfAreaClaimant)

    expect(await readTestCopyrightTrustedFlaggerMatch(boosted)).toEqual({
      flaggerId: inAreaFlagger.id,
      inArea: true,
    })
    expect(await readTestCopyrightTrustedFlaggerMatch(outOfArea)).toEqual({
      flaggerId: outOfAreaFlagger.id,
      inArea: false,
    })

    const fixture = await createCopyrightFormFixture()
    const target = fixture.form.targets[0]!
    const { intake } = await createCopyrightFormIntake({
      currentUser: null,
      requesterIdentity: `guest:${crypto.randomUUID()}`,
      idempotencyKey: crypto.randomUUID(),
      request: {
        jurisdiction: 'us_dmca',
        claimantDisplayName: 'Guest claimant',
        claimantContact: `claimant-${crypto.randomUUID()}@example.test`,
        claimantEmail: `claimant-${crypto.randomUUID()}@example.test`,
        workDescription: 'A photograph owned by the guest claimant.',
        goodFaithBelief: true,
        accuracyAuthorityUnderPenaltyOfPerjury: true,
        electronicSignature: 'Guest claimant',
        claimantTargets: [
          {
            surfaceKind: 'post-image',
            postId: target.post_id,
            imageId: target.image_id,
            hostedUseUrl: target.target_url,
          },
        ],
      },
    })
    const missed = intake.copyright_notice_id
    await insertReviewedCopyrightFormIntake({ noticeId: missed, reviewerUserId: moderator.id })
    await insertOpenCopyrightCounterNoticeDeadline({
      noticeId: missed,
      reviewerUserId: moderator.id,
      state: 'missed',
      now: decisionNow,
    })

    const ownedIds = [unmatched, boosted, outOfArea, missed]
    // Other tests commit notices between urgency tiers. Scope cross-tier reads to
    // these fixtures so each unrelated notice cannot add another page.
    const noticeIds = [...ownedIds, interleavingControl]
    restoreConfig = overrideDynamicConfigFieldsForTest(copyrightConfig, {
      trustedFlaggerPriority: false,
    })
    const off = await listCopyrightStaffQueuePage(moderator, { noticeIds, limit: noticeIds.length })
    expect(off.copyright_notices.map(item => item.id)).toEqual([
      missed,
      unmatched,
      interleavingControl,
      boosted,
      outOfArea,
    ])

    restoreConfig()
    restoreConfig = overrideDynamicConfigFieldsForTest(copyrightConfig, {
      trustedFlaggerPriority: true,
    })
    const on = await listCopyrightStaffQueuePage(moderator, { noticeIds, limit: noticeIds.length })
    const expected = [missed, boosted, unmatched, interleavingControl, outOfArea]
    expect(on.copyright_notices.map(item => item.id)).toEqual(expected)
    expect(on.copyright_notices[0]).toMatchObject({ id: missed, reasons: ['deadline_missed'] })
    expect(on.copyright_notices[1]).toMatchObject({
      id: boosted,
      reasons: ['territorial_notice_review'],
    })
    const effects = await Promise.all(ownedIds.map(readTestTrustedFlaggerNoticeEffects))
    for (const effect of effects) {
      expect(effect).toEqual({
        hasDecision: false,
        hasRestriction: false,
      })
    }

    let after: string | undefined
    for (const id of expected) {
      const page = await listCopyrightStaffQueuePage(moderator, { noticeIds, limit: 1, after })
      expect(page.copyright_notices.map(item => item.id)).toEqual([id])
      expect(page.page_info.has_next_page).toBe(id !== outOfArea)
      after = page.page_info.end_cursor ?? undefined
    }

    await withCopyrightStaffQueueHttp(moderator, async ({ read, rejectPriorCursor }) => {
      const page = await read([boosted], true, 1)
      expect(page.observedIds).toEqual([boosted])

      const priorCursor = encodeScopedTierPreciseUuidCursor(
        '2026-01-01T00:00:00.000000Z',
        2,
        crypto.randomUUID(),
        priorQueueCursorScope,
      )
      await rejectPriorCursor(priorCursor)
    })
    expect(await withdrawCopyrightJurisdictionPolicyApproval(administrator, approval.id)).toEqual({
      id: expect.any(String),
    })
    ownedApprovalId = undefined
  })
})
