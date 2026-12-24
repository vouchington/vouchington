import { describe, expect, it } from 'vitest'
import {
  getDynamicConfigNamespace,
  updateDynamicConfigNamespace,
} from '@services/dynamic-config-admin'
import { getAutomaticWithholdingWindow } from '@services/copyright-notices/automatic-withholding-since'
import { createRequest } from '@voucha/test-helpers/api/server'
import { countDynamicConfigAuditRows, createTestUser } from '@voucha/test-helpers'
import {
  deleteSavedDynamicConfigFields,
  getDynamicConfigAuditRowId,
} from '@voucha/test-helpers/sql-dynamic-config'
import { cleanupHistoryFixtureIds } from '@voucha/test-helpers/history-retention-cleanup'
import {
  overrideDynamicConfigFieldsForTest,
  persistDynamicConfigTestBaseline,
} from '@voucha/test-helpers/dynamic-config'
import {
  copyrightConfig,
  getAutomaticWithholdingThresholds,
  getCopyrightReviewTargetMinutes,
  getCopyrightDsaSorDatabaseFrom,
  isCopyrightEvidenceRetentionDeletionEnabled,
} from '@services/copyright-notices/config'

const path = '/api/v1/dynamic-config/namespaces/copyright'

// These tests save to the real copyright row, so they stay in one file: files run in parallel.
describe('copyright dynamic-config namespace', () => {
  it('launches with the review target unset, so only missed deadlines page', async () => {
    const developer = await createTestUser({ extraRoles: ['developer'] })
    const request = createRequest()
    await request.authenticateAs(developer)

    const current = await request.get(path).expect(200)

    expect(current.body.namespace.fields).toContainEqual(
      expect.objectContaining({
        name: 'reviewTargetMinutes',
        type: 'number',
        value: 0,
        default_value: 0,
        min_value: 0,
        max_value: 10_080,
        integer: true,
      }),
    )
    expect(await getCopyrightReviewTargetMinutes()).toBeNull()
    await request
      .patch(path)
      .send({ config: { reviewTargetMinutes: -1 }, expected: { reviewTargetMinutes: 0 } })
      .expect(400)
  })

  it('launches with the approved case purge enabled and exposes its pause switch', async () => {
    const developer = await createTestUser({ extraRoles: ['developer'] })
    const request = createRequest()
    await request.authenticateAs(developer)

    const current = await request.get(path).expect(200)

    expect(current.body.namespace.fields).toContainEqual(
      expect.objectContaining({
        name: 'evidenceRetentionDeletion',
        type: 'boolean',
        value: true,
        default_value: true,
      }),
    )
    expect(await isCopyrightEvidenceRetentionDeletionEnabled()).toBe(true)
  })

  it('launches with automatic provisional withholding off and every abuse gate unset', async () => {
    const [developer, moderator] = await Promise.all([
      createTestUser({ extraRoles: ['developer'] }),
      createTestUser({ extraRoles: ['moderator'] }),
    ])
    const request = createRequest()
    await request.authenticateAs(developer)
    const current = await request.get(path).expect(200)
    expect(current.body.namespace.config).toEqual({
      automaticProvisionalWithholding: false,
      automaticProvisionalWithholdingSince: '',
      mcpDecisionTools: false,
      staffEmailQueueInspectedRowCap: 256,
      claimantMisuseWindowSize: 1000,
      claimantTargetsMax: 20,
      reviewTargetMinutes: 0,
      evidenceRetentionDeletion: true,
      staydownMatching: false,
      trustedFlaggerPriority: false,
      dsaTransparencyReports: false,
      euRedress: false,
      dsaSorDatabase: false,
      dsaSorDatabaseFrom: '',
      automaticWithholdingMinTrustTier: -1,
      automaticWithholdingMinAccountAgeDays: -1,
      automaticWithholdingClaimantDailyCap: -1,
      automaticWithholdingPosterDailyCap: -1,
    })
    expect(current.body.namespace.fields).toContainEqual(
      expect.objectContaining({
        name: 'mcpDecisionTools',
        type: 'boolean',
        value: false,
        default_value: false,
      }),
    )
    expect(await getAutomaticWithholdingThresholds()).toBeNull()
    const moderatorRequest = createRequest()
    await moderatorRequest.authenticateAs(moderator)
    await moderatorRequest
      .patch(path)
      .send({
        config: { automaticProvisionalWithholding: true },
        expected: { automaticProvisionalWithholding: true },
      })
      .expect(403)
    await moderatorRequest
      .patch(path)
      .send({
        config: { automaticWithholdingPosterDailyCap: 3 },
        expected: { automaticWithholdingPosterDailyCap: -1 },
      })
      .expect(403)
  })

  it('audits a developer setting an abuse gate and rejects an out-of-range value', async () => {
    const developer = await createTestUser({ extraRoles: ['developer'] })
    const request = createRequest()
    await request.authenticateAs(developer)
    await request
      .patch(path)
      .send({
        config: { automaticWithholdingClaimantDailyCap: -2 },
        expected: { automaticWithholdingClaimantDailyCap: -1 },
      })
      .expect(400)
    expect(await countDynamicConfigAuditRows('copyright', developer.id)).toBe(0)

    try {
      const updated = await request
        .patch(path)
        .send({
          config: { automaticWithholdingPosterDailyCap: 3 },
          expected: { automaticWithholdingPosterDailyCap: -1 },
        })
        .expect(200)

      expect(updated.body).toMatchObject({
        changed: true,
        namespace: { config: { automaticWithholdingPosterDailyCap: 3 } },
      })
      const history = await request.get(`${path}/history`).expect(200)
      expect(
        history.body.history.find(
          (entry: { changed_by: { id: string } | null }) => entry.changed_by?.id === developer.id,
        ),
      ).toMatchObject({
        namespace: 'copyright',
        changed_fields: { automaticWithholdingPosterDailyCap: { previous: -1, next: 3 } },
      })
      // One gate set is not enough: the rest are still unset, so automation still fails closed.
      expect(await getAutomaticWithholdingThresholds()).toBeNull()
    } finally {
      // The route persisted the gate to the shared test Valkey; put the launch default back.
      await deleteSavedDynamicConfigFields(copyrightConfig.key)
      await persistDynamicConfigTestBaseline(copyrightConfig)
    }
  })

  it('accepts only a real UTC calendar date for DSA statement submissions', async () => {
    const developer = await createTestUser({ extraRoles: ['developer'] })
    const request = createRequest()
    await request.authenticateAs(developer)
    expect(await getCopyrightDsaSorDatabaseFrom()).toBeNull()
    for (const value of ['2026-13-40', '2026-02-30', '0000-01-01', 20261003]) {
      await request
        .patch(path)
        .send({ config: { dsaSorDatabaseFrom: value }, expected: { dsaSorDatabaseFrom: '' } })
        .expect(400)
    }
    try {
      await request
        .patch(path)
        .send({
          config: { dsaSorDatabaseFrom: '2026-10-03' },
          expected: { dsaSorDatabaseFrom: '' },
        })
        .expect(200)
      expect((await getCopyrightDsaSorDatabaseFrom())?.toISOString()).toBe(
        '2026-10-03T00:00:00.000Z',
      )
      await request
        .patch(path)
        .send({
          config: { dsaSorDatabaseFrom: '' },
          expected: { dsaSorDatabaseFrom: '2026-10-03' },
        })
        .expect(200)
      expect(await getCopyrightDsaSorDatabaseFrom()).toBeNull()
    } finally {
      await deleteSavedDynamicConfigFields(copyrightConfig.key)
      await persistDynamicConfigTestBaseline(copyrightConfig)
    }
  })

  it('publishes the on-period with the switch and retains it after audit deletion', async () => {
    const admin = await createTestUser({ administrator: true })
    await copyrightConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(copyrightConfig, {
      automaticProvisionalWithholding: false,
      automaticProvisionalWithholdingSince: '',
    })
    const deleteOwnAuditRow = async () =>
      cleanupHistoryFixtureIds('dynamic_configuration_revisions', [
        await getDynamicConfigAuditRowId('copyright', admin.id),
      ])
    try {
      const readPublishedSince = async () =>
        (await getDynamicConfigNamespace(admin, 'copyright'))?.config
          .automaticProvisionalWithholdingSince
      expect(await readPublishedSince()).toBe('')
      await expect(getAutomaticWithholdingWindow()).resolves.toEqual({
        enabled: false,
        since: null,
      })
      const result = await updateDynamicConfigNamespace(admin, 'copyright', {
        automaticProvisionalWithholding: true,
      })
      expect(result?.changed).toBe(true)
      const published = await readPublishedSince()
      if (typeof published !== 'string' || published === '') {
        throw new Error('expected the switch-on instant')
      }
      const since = new Date(published)
      expect(since.toISOString()).toBe(published)
      await expect(getAutomaticWithholdingWindow()).resolves.toEqual({ enabled: true, since })
      await deleteOwnAuditRow()
      expect(await readPublishedSince()).toBe(published)
      await expect(getAutomaticWithholdingWindow()).resolves.toEqual({ enabled: true, since })
      await updateDynamicConfigNamespace(admin, 'copyright', {
        automaticProvisionalWithholding: false,
      })
      await deleteOwnAuditRow()
      expect(await readPublishedSince()).toBe('')
      await expect(getAutomaticWithholdingWindow()).resolves.toEqual({
        enabled: false,
        since: null,
      })
    } finally {
      await deleteSavedDynamicConfigFields(copyrightConfig.key)
      restore()
    }
  })
})
