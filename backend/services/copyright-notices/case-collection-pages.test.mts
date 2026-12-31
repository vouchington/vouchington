import { describe, expect, it } from 'vitest'
import { createTestEuParticipantCase } from '@voucha/test-helpers/copyright-eu-participant-cases'
import { createTestTerritorialRestrictionScene } from '@voucha/test-helpers/copyright-territorial-restriction-fixtures'
import { withTrackedPostgresCheckouts } from '@voucha/test-helpers/postgres-checkouts'
import { observeTestPostgresClientQueries } from '@voucha/test-helpers/postgres-query-pool-observer'
import { useCopyrightIntakeEnvironment } from '@voucha/test-helpers/services/copyright-notices/intake-environment'
import { useCopyrightSwitches } from '@voucha/test-helpers/services/copyright-notices/launch-switches'
import { listCopyrightEuSettlements } from './case-collection-pages.mts'
import { recordEuDisputeSettlementReferral } from './eu-dispute-settlement.mts'

function summarizeTransactions(queries: readonly { text: string }[]) {
  const texts = queries.map(query => query.text)
  return {
    total: texts.length,
    begins: texts.filter(text => text.trimEnd().endsWith('BEGIN')).length,
    commits: texts.filter(text => text.trimEnd().endsWith('COMMIT')).length,
    rollbacks: texts.filter(text => text.trimEnd().endsWith('ROLLBACK')).length,
    caseQueries: texts.filter(text => text.includes('listCopyrightEuSettlements:case')).length,
    viewerRoleQueries: texts.filter(text => text.includes('getCopyrightNoticeViewerRole')).length,
    settlementQueries: texts.filter(text => text.includes('selectSettlementRows')).length,
  }
}

describe('listCopyrightEuSettlements', () => {
  useCopyrightIntakeEnvironment()
  useCopyrightSwitches('euRedress')

  it('uses one connection and one transaction for claimant, poster, staff, and staff audit views', async () => {
    const scene = await createTestEuParticipantCase('restrict')
    const noticeId = scene.receipt.notice_id
    const claimantReferral = await recordEuDisputeSettlementReferral(scene.staff, noticeId, {
      bodyName: `Claimant body ${scene.suffix}`,
      referredAt: new Date(),
      referredByParty: 'notifier',
      referredByUserId: scene.notifier.id,
    })
    const posterReferral = await recordEuDisputeSettlementReferral(scene.staff, noticeId, {
      bodyName: `Poster body ${scene.suffix}`,
      referredAt: new Date(),
      referredByParty: 'poster',
      referredByUserId: scene.poster.id,
    })

    const claimantRun = await withTrackedPostgresCheckouts(async checkouts => {
      const observed = await observeTestPostgresClientQueries(() =>
        listCopyrightEuSettlements(scene.notifier, noticeId, { limit: 25 }),
      )
      return {
        ...observed,
        totalCheckouts: checkouts.total(),
        peakCheckouts: checkouts.peak(),
        heldCheckouts: checkouts.held(),
      }
    })
    expect(claimantRun.totalCheckouts).toBe(1)
    expect(claimantRun.peakCheckouts).toBe(1)
    expect(claimantRun.heldCheckouts).toBe(0)
    expect(summarizeTransactions(claimantRun.queries)).toEqual({
      total: 4,
      begins: 1,
      commits: 1,
      rollbacks: 0,
      caseQueries: 1,
      viewerRoleQueries: 0,
      settlementQueries: 1,
    })
    expect(claimantRun.result.results.map(row => row.id)).toEqual([claimantReferral.id])
    expect(JSON.stringify(claimantRun.result.results)).not.toContain('referred_by_id')

    const posterRun = await withTrackedPostgresCheckouts(async checkouts => {
      const observed = await observeTestPostgresClientQueries(() =>
        listCopyrightEuSettlements(scene.poster, noticeId, { limit: 25 }),
      )
      return {
        ...observed,
        totalCheckouts: checkouts.total(),
        peakCheckouts: checkouts.peak(),
        heldCheckouts: checkouts.held(),
      }
    })
    expect(posterRun.totalCheckouts).toBe(1)
    expect(posterRun.peakCheckouts).toBe(1)
    expect(posterRun.heldCheckouts).toBe(0)
    expect(summarizeTransactions(posterRun.queries)).toEqual({
      total: 4,
      begins: 1,
      commits: 1,
      rollbacks: 0,
      caseQueries: 1,
      viewerRoleQueries: 0,
      settlementQueries: 1,
    })
    expect(posterRun.result.results.map(row => row.id)).toEqual([posterReferral.id])
    expect(JSON.stringify(posterRun.result.results)).not.toContain('referred_by_id')

    const staffParticipantRun = await withTrackedPostgresCheckouts(async checkouts => {
      const observed = await observeTestPostgresClientQueries(() =>
        listCopyrightEuSettlements(scene.staff, noticeId, { limit: 25 }),
      )
      return {
        ...observed,
        totalCheckouts: checkouts.total(),
        peakCheckouts: checkouts.peak(),
        heldCheckouts: checkouts.held(),
      }
    })
    expect(staffParticipantRun.totalCheckouts).toBe(1)
    expect(staffParticipantRun.peakCheckouts).toBe(1)
    expect(staffParticipantRun.heldCheckouts).toBe(0)
    expect(summarizeTransactions(staffParticipantRun.queries)).toEqual({
      total: 4,
      begins: 1,
      commits: 1,
      rollbacks: 0,
      caseQueries: 1,
      viewerRoleQueries: 0,
      settlementQueries: 1,
    })
    expect(staffParticipantRun.result.results.map(row => row.id)).toEqual(
      [claimantReferral.id, posterReferral.id].toSorted(),
    )
    expect(JSON.stringify(staffParticipantRun.result.results)).not.toContain('referred_by_id')

    const staffAuditRun = await withTrackedPostgresCheckouts(async checkouts => {
      const observed = await observeTestPostgresClientQueries(() =>
        listCopyrightEuSettlements(scene.staff, noticeId, { limit: 25 }, true),
      )
      return {
        ...observed,
        totalCheckouts: checkouts.total(),
        peakCheckouts: checkouts.peak(),
        heldCheckouts: checkouts.held(),
      }
    })
    expect(staffAuditRun.totalCheckouts).toBe(1)
    expect(staffAuditRun.peakCheckouts).toBe(1)
    expect(staffAuditRun.heldCheckouts).toBe(0)
    expect(summarizeTransactions(staffAuditRun.queries)).toEqual({
      total: 4,
      begins: 1,
      commits: 1,
      rollbacks: 0,
      caseQueries: 1,
      viewerRoleQueries: 0,
      settlementQueries: 1,
    })
    expect(staffAuditRun.result.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: claimantReferral.id,
          referred_by_party: 'notifier',
          referred_by_id: scene.notifier.id,
        }),
        expect.objectContaining({
          id: posterReferral.id,
          referred_by_party: 'poster',
          referred_by_id: scene.poster.id,
        }),
      ]),
    )
  })

  it('returns 404 for missing or non-EU notices and 403 for non-participants and non-staff audit', async () => {
    const [euScene, ukScene] = await Promise.all([
      createTestEuParticipantCase('no_action'),
      createTestTerritorialRestrictionScene('uk'),
    ])
    const missingId = crypto.randomUUID()

    await expect(
      listCopyrightEuSettlements(euScene.notifier, missingId, { limit: 25 }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      listCopyrightEuSettlements(euScene.staff, missingId, { limit: 25 }, true),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      listCopyrightEuSettlements(euScene.staff, ukScene.noticeId, { limit: 25 }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      listCopyrightEuSettlements(euScene.staff, ukScene.noticeId, { limit: 25 }, true),
    ).rejects.toMatchObject({ status: 404 })

    const strangerRun = await withTrackedPostgresCheckouts(async checkouts => {
      let caught: unknown
      const observed = await observeTestPostgresClientQueries(async () => {
        try {
          await listCopyrightEuSettlements(euScene.stranger, euScene.receipt.notice_id, {
            limit: 25,
          })
        } catch (err) {
          caught = err
        }
      })
      return {
        caught,
        queries: observed.queries,
        totalCheckouts: checkouts.total(),
        peakCheckouts: checkouts.peak(),
        heldCheckouts: checkouts.held(),
      }
    })
    expect(strangerRun.caught).toMatchObject({ status: 403 })
    expect(strangerRun.totalCheckouts).toBe(1)
    expect(strangerRun.peakCheckouts).toBe(1)
    expect(strangerRun.heldCheckouts).toBe(0)
    expect(summarizeTransactions(strangerRun.queries)).toEqual({
      total: 3,
      begins: 1,
      commits: 0,
      rollbacks: 1,
      caseQueries: 1,
      viewerRoleQueries: 0,
      settlementQueries: 0,
    })

    await expect(
      listCopyrightEuSettlements(euScene.notifier, euScene.receipt.notice_id, { limit: 25 }, true),
    ).rejects.toMatchObject({ status: 403 })
  })
})
