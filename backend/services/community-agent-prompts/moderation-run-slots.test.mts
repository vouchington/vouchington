import { describe, expect, it, onTestFinished } from 'vitest'
import { claimClassifierRun, reserveClassifierRun } from '@services/classifier-runs'
import { claimCommunityClassifierSlot } from '@services/classifiers/community-slots'
import { moderatorEvalsConfig } from '@services/classifiers/moderator-evals-config'
import {
  createCommunityModerationFixture,
  requestCommunityModerationFixtureRun,
  reserveCommunityModerationFixtureRun,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createCommunityModerationRunAdapter } from './moderation-run-adapter.mts'

describe('community classifier dispatch', () => {
  const adapter = createCommunityModerationRunAdapter()

  it('settles a request without reserving a provider run for an unsponsored community', async () => {
    await moderatorEvalsConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const fixture = await createCommunityModerationFixture()
    await requestCommunityModerationFixtureRun(fixture)
    await expect(reserveClassifierRun(adapter, fixture.subject)).resolves.toEqual({
      kind: 'no-work',
    })
  })

  it('rechecks a queued run when gating turns on and permits it once sponsored', async () => {
    await moderatorEvalsConfig.waitForInitialization()
    const fixture = await createCommunityModerationFixture()
    const run = await reserveCommunityModerationFixtureRun(fixture)
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const target = { ...run, leaseSeconds: 60 }
    await expect(claimClassifierRun(adapter, target)).resolves.toEqual({ kind: 'stale' })
    await claimCommunityClassifierSlot(fixture.creator.id, fixture.community.id)
    await expect(claimClassifierRun(adapter, target)).resolves.toMatchObject({ kind: 'claimed' })
  })
})
