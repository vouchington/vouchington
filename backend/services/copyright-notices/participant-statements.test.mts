import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { copyrightSweepConfig } from './work-limits.mts'
import { getCopyrightPublicNoticeDetail } from './read-models.mts'
import { createTestUser } from '@voucha/test-helpers'
import { createSignedInCopyrightForm } from '@voucha/test-helpers/services/copyright-notices/screened-form'
import { useCopyrightIntakeEnvironment } from '@voucha/test-helpers/services/copyright-notices/intake-environment'
import { reviewCopyrightFormIntake } from './form-reviews.mts'
import {
  observeTestPostgresClientQueries,
  observeTestPostgresQueryPools,
} from '@voucha/test-helpers/postgres-query-pool-observer'
import { getCopyrightParticipantNoticeDetail } from './read-models-participant.mts'

describe('public notice detail', () => {
  useCopyrightIntakeEnvironment()
  it('returns distinct targets in ID order across cursor batches', async () => {
    const notice = await createSignedInCopyrightForm(2)
    await reviewCopyrightFormIntake({
      intakeId: notice.intake.id,
      currentUser: await createTestUser({ extraRoles: ['moderator'] }),
      is_accepted: true,
      rationale: 'Complete notice.',
    })
    onTestFinished(overrideDynamicConfigFieldsForTest(copyrightSweepConfig, { batch_size: 1 }))
    const detail = await getCopyrightPublicNoticeDetail(notice.intake.copyright_notice_id)
    const ids = detail?.targets.map(target => target.id) ?? []
    expect(new Set(ids).size).toBe(2)
    expect(ids).toEqual(ids.toSorted())
  })
})

describe('private participant statement projection', () => {
  useCopyrightIntakeEnvironment()
  it('shows only the viewer statements, and omits staff', async () => {
    const [poster, claimant, other, moderator] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser({ extraRoles: ['moderator'] }),
    ])
    const notice = await createSignedInCopyrightForm(1, { poster, claimant })
    await reviewCopyrightFormIntake({
      intakeId: notice.intake.id,
      currentUser: moderator,
      is_accepted: true,
      rationale: 'Complete notice.',
    })
    const caseId = notice.intake.copyright_notice_id
    expect((await getCopyrightParticipantNoticeDetail(caseId, poster))?.statements).toEqual([
      expect.objectContaining({
        delivery_kind: 'poster_restriction_notice',
        sent_at: null,
        text: expect.stringContaining('worldwide'),
      }),
    ])
    expect((await getCopyrightParticipantNoticeDetail(caseId, claimant))?.statements).toEqual([
      expect.objectContaining({ delivery_kind: 'claimant_decision_notice' }),
    ])
    expect(await getCopyrightParticipantNoticeDetail(caseId, other)).toBeNull()
    expect((await getCopyrightParticipantNoticeDetail(caseId, moderator))?.statements).toEqual([])
  })
  it('never opens an unaccepted notice case for its notifier', async () => {
    const claimant = await createTestUser()
    const notice = await createSignedInCopyrightForm(1, { claimant })
    await reviewCopyrightFormIntake({
      intakeId: notice.intake.id,
      currentUser: await createTestUser({ extraRoles: ['moderator'] }),
      is_accepted: false,
      rationale: 'Incomplete notice.',
    })
    expect(
      await getCopyrightParticipantNoticeDetail(notice.intake.copyright_notice_id, claimant),
    ).toBeNull()
  })
  it('includes both roles addressed to a claimant who also owns the reported post', async () => {
    const participant = await createTestUser()
    const notice = await createSignedInCopyrightForm(1, {
      claimant: participant,
      poster: participant,
    })
    await reviewCopyrightFormIntake({
      intakeId: notice.intake.id,
      currentUser: await createTestUser({ extraRoles: ['moderator'] }),
      is_accepted: true,
      rationale: 'Complete notice.',
    })
    const detail = await getCopyrightParticipantNoticeDetail(
      notice.intake.copyright_notice_id,
      participant,
    )
    expect(detail?.viewer_role).toBe('claimant')
    expect(detail?.statements.map(row => row.delivery_kind).toSorted()).toEqual([
      'claimant_decision_notice',
      'poster_restriction_notice',
    ])
    expect(
      await getCopyrightParticipantNoticeDetail(
        notice.intake.copyright_notice_id,
        await createTestUser(),
      ),
    ).toBeNull()
  })

  it('reads notice head from the primary outside a transaction and opens one transaction for a participant', async () => {
    const [poster, claimant, stranger, staff] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser({ extraRoles: ['moderator'] }),
    ])
    const notice = await createSignedInCopyrightForm(1, { poster, claimant })
    await reviewCopyrightFormIntake({
      intakeId: notice.intake.id,
      currentUser: staff,
      is_accepted: true,
      rationale: 'Complete notice.',
    })
    const caseId = notice.intake.copyright_notice_id
    const { result, pools } = await observeTestPostgresQueryPools(
      '/* getCopyrightParticipantNoticeDetail:notice */',
      () => getCopyrightParticipantNoticeDetail(caseId, claimant),
    )
    expect(result).toMatchObject({
      jurisdiction: 'us_dmca',
      viewer_role: 'claimant',
    })
    expect(pools).toEqual(['write'])

    const clientObserved = await observeTestPostgresClientQueries(() =>
      getCopyrightParticipantNoticeDetail(caseId, claimant),
    )
    expect(
      clientObserved.queries.filter(query =>
        query.text.includes('getCopyrightParticipantNoticeDetail:notice'),
      ),
    ).toEqual([])
    expect(clientObserved.queries.filter(query => query.text.includes('BEGIN'))).toHaveLength(1)

    const strangerObserved = await observeTestPostgresClientQueries(() =>
      getCopyrightParticipantNoticeDetail(caseId, stranger),
    )
    expect(strangerObserved.result).toBeNull()
    expect(strangerObserved.queries).toEqual([])
  })
})
